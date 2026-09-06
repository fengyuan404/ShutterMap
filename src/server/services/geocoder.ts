/**
 * 地名搜索代理（§7.8）：Photon 为主、Nominatim 为备。
 * - 统一 User-Agent + ≥1 次/秒限速（遵守上游政策）
 * - 内存 LRU 缓存，TTL 24h（个人使用命中率高）
 * - fetch 可注入，便于测试；上游不可用时 geocode 抛错、reverse 返回空名（不阻塞建点）
 */
import type { GeocodeResult } from '../../shared/api';

export type FetchLike = typeof fetch;

/** 视野偏置（软性）：给上游提示用户当前关注的地图范围，不硬性限定结果 */
export interface GeocodeBias {
  /** [minLng, minLat, maxLng, maxLat] */
  bbox: [number, number, number, number];
}

export interface Geocoder {
  geocode(q: string, limit?: number, bias?: GeocodeBias): Promise<GeocodeResult[]>;
  reverse(lat: number, lng: number): Promise<{ name: string }>;
}

const TTL_MS = 24 * 60 * 60 * 1000;
const MIN_INTERVAL_MS = 1100;
const CACHE_MAX = 500;
const UA = 'ShutterMap/0.1 (personal self-hosted spot manager)';

export function createGeocoder(fetchImpl: FetchLike = fetch): Geocoder {
  const cache = new Map<string, { at: number; results: GeocodeResult[] }>();
  let lastCallAt = 0;

  async function throttledFetch(url: string): Promise<Response> {
    const wait = lastCallAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCallAt = Date.now();
    return fetchImpl(url, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(8000),
    });
  }

  const cacheGet = (key: string): GeocodeResult[] | null => {
    const hit = cache.get(key);
    if (!hit) return null;
    cache.delete(key);
    if (Date.now() - hit.at > TTL_MS) return null;
    cache.set(key, hit); // LRU：重插到队尾
    return hit.results;
  };
  const cacheSet = (key: string, results: GeocodeResult[]): void => {
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, { at: Date.now(), results });
  };

  async function searchPhoton(q: string, limit: number, bias?: GeocodeBias): Promise<GeocodeResult[]> {
    let url = `https://photon.komoot.io/api?q=${encodeURIComponent(q)}&limit=${limit}`;
    if (bias) {
      // 软偏置：偏好视野中心附近的结果（不硬性限定）
      const [minLng, minLat, maxLng, maxLat] = bias.bbox;
      url += `&lat=${(minLat + maxLat) / 2}&lon=${(minLng + maxLng) / 2}`;
    }
    const res = await throttledFetch(url);
    if (!res.ok) throw new Error(`photon ${res.status}`);
    const data = (await res.json()) as {
      features?: Array<{ properties?: Record<string, string> }>;
    };
    return (data.features ?? [])
      .map((f): GeocodeResult | null => {
        const p = f.properties ?? {};
        const name = p.name ?? [p.street, p.housenumber].filter(Boolean).join(' ');
        // 行政区拆到 region 字段（前端单独展示），name 保持纯名称
        const region = [p.city ?? p.county ?? p.district, p.state, p.country]
          .filter((v, i, arr): v is string => Boolean(v) && arr.indexOf(v) === i)
          .join(' · ');
        const coords = (f as unknown as { geometry?: { coordinates?: [number, number] } }).geometry
          ?.coordinates;
        if (!name || !coords) return null;
        return { name, region: region || undefined, lng: coords[0], lat: coords[1] };
      })
      .filter((v): v is GeocodeResult => v !== null);
  }

  async function searchNominatim(q: string, limit: number, bias?: GeocodeBias): Promise<GeocodeResult[]> {
    let url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=${limit}&accept-language=zh-CN`;
    if (bias) {
      // 软偏置：viewbox 不带 bounded=1，只影响排序、不硬性限定（保留"故意搜外地"能力）
      const [minLng, minLat, maxLng, maxLat] = bias.bbox;
      url += `&viewbox=${minLng},${maxLat},${maxLng},${minLat}`;
    }
    const res = await throttledFetch(url);
    if (!res.ok) throw new Error(`nominatim ${res.status}`);
    const data = (await res.json()) as Array<{ display_name?: string; lat?: string; lon?: string }>;
    return data
      .map((r): GeocodeResult | null => {
        if (!r.display_name || r.lat == null || r.lon == null) return null;
        // 第 1 段为名称，其后是行政区链（展示取 3 段，避免过长）
        const segments = r.display_name.split(', ').map((s) => s.trim());
        const name = segments[0] ?? '';
        const region = segments.slice(1, 4).filter(Boolean).join(' · ');
        if (!name) return null;
        return { name, region: region || undefined, lat: Number(r.lat), lng: Number(r.lon) };
      })
      .filter((v): v is GeocodeResult => v !== null);
  }

  return {
    async geocode(q, limit = 6, bias?): Promise<GeocodeResult[]> {
      const n = Math.min(Math.max(Math.trunc(limit) || 6, 1), 20);
      const key = `q:${q}:${n}:${bias ? bias.bbox.join(',') : ''}`;
      const hit = cacheGet(key);
      if (hit) return hit;

      let results: GeocodeResult[] = [];
      let photonFailed = false;
      try {
        results = await searchPhoton(q, n, bias);
      } catch {
        photonFailed = true;
      }
      if (results.length === 0) {
        try {
          results = await searchNominatim(q, n, bias);
        } catch {
          if (photonFailed) throw new Error('地名搜索服务暂时不可用，可直接在地图上点选位置');
        }
      }
      cacheSet(key, results);
      return results;
    },

    async reverse(lat, lng): Promise<{ name: string }> {
      const key = `r:${lat.toFixed(5)},${lng.toFixed(5)}`;
      const hit = cacheGet(key);
      if (hit) return { name: hit[0]?.name ?? '' };

      let name = '';
      try {
        const res = await throttledFetch(
          `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`,
        );
        if (res.ok) {
          const data = (await res.json()) as { features?: Array<{ properties?: Record<string, string> }> };
          const p = data.features?.[0]?.properties;
          if (p?.name) {
            name = [p.name, p.city ?? p.county, p.state ?? p.country].filter(Boolean).join(' · ');
          }
        }
      } catch {
        /* 落到空名，不阻塞建点 */
      }
      cacheSet(key, name ? [{ name, lat, lng }] : []);
      return { name };
    },
  };
}
