/**
 * 搜索编排（§7.8，两级 provider）：
 * ① 天地图「视野内搜索」（浏览器直连，配 Key 时为主源）——中文 POI 覆盖远好于 OSM 系；
 * ② 零结果/失败时静默回退服务端代理（Photon/Nominatim，带视野软偏置）。
 * 天地图搜索接口强制浏览器端访问（服务端调用 403「权限类型错误」），故只能直连。
 */
import { api } from './api';
import type { GeocodeResult } from '../../shared/api';

/** 当前地图视野（由 MapView 在 moveend 时上报） */
export interface MapBounds {
  /** [minLng, minLat, maxLng, maxLat] */
  bbox: [number, number, number, number];
  zoom: number;
}

interface TdtPoi {
  name?: string;
  /** "经度,纬度" 逗号串（CGCS2000，与 WGS-84 厘米级一致） */
  lonlat?: string;
  /** 以下行政区字段需请求 show:2（详细 POI 信息）才返回，基本档实测为空 */
  province?: string;
  city?: string;
  county?: string;
}

/** 视野太窄（放大太深）时按中心外扩到最小跨度，避免漏掉近处结果 */
const MIN_SPAN_DEG = 0.2;
/** 天地图视野内搜索零结果时，再按城市级跨度（约 100km）重试一次：目标常在视野外但同城 */
const CITY_SPAN_DEG = 1.0;

function widenBbox(bbox: MapBounds['bbox'], minSpanDeg: number): MapBounds['bbox'] {
  const [minLng, minLat, maxLng, maxLat] = bbox;
  const cLng = (minLng + maxLng) / 2;
  const cLat = (minLat + maxLat) / 2;
  const spanLng = Math.max(maxLng - minLng, minSpanDeg);
  const spanLat = Math.max(maxLat - minLat, minSpanDeg);
  return [cLng - spanLng / 2, cLat - spanLat / 2, cLng + spanLng / 2, cLat + spanLat / 2];
}

async function tiandituViewSearch(
  baseUrl: string,
  q: string,
  bounds: MapBounds,
  minSpanDeg: number,
): Promise<GeocodeResult[]> {
  const [minLng, minLat, maxLng, maxLat] = widenBbox(bounds.bbox, minSpanDeg);
  const postStr = {
    keyWord: q,
    mapBound: `${minLng},${minLat},${maxLng},${maxLat}`,
    level: String(Math.min(Math.max(Math.round(bounds.zoom), 1), 18)),
    queryType: 2, // 2 = 视野内搜索（官方地名搜索 V2.0）
    start: 0,
    count: 10,
    show: 2, // 详细 POI 信息：带 province/city/county（基本档实测为空）
  };
  const res = await fetch(`${baseUrl}&postStr=${encodeURIComponent(JSON.stringify(postStr))}`);
  if (!res.ok) throw new Error(`tianditu search ${res.status}`);
  const data = (await res.json()) as { resultType?: number; pois?: TdtPoi[] };
  // resultType=4 是"建议词搜索"（无 pois），视为零结果走回退
  const pois = data.resultType === 4 ? [] : (data.pois ?? []);
  return pois.flatMap((p): GeocodeResult[] => {
    if (!p.name || !p.lonlat) return [];
    const [lng, lat] = p.lonlat.split(',').map(Number);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    const region = [p.city || p.province, p.county]
      .filter((v): v is string => Boolean(v))
      .filter((v, i, a) => a.indexOf(v) === i)
      .join(' · ');
    return [{ name: p.name, region: region || undefined, lat, lng }];
  });
}

export async function searchPlaces(opts: {
  q: string;
  bounds: MapBounds | null;
  tiandituSearchUrl: string | null;
}): Promise<GeocodeResult[]> {
  const { q, bounds, tiandituSearchUrl } = opts;
  if (tiandituSearchUrl && bounds) {
    // 近处优先：先按当前视野搜，零结果再扩到城市级；请求级失败（网络/配额/Key）直接放弃天地图
    for (const span of [MIN_SPAN_DEG, CITY_SPAN_DEG]) {
      try {
        const results = await tiandituViewSearch(tiandituSearchUrl, q, bounds, span);
        if (results.length > 0) return results;
      } catch {
        break;
      }
    }
  }
  return api.geocode(q, bounds ? { bbox: bounds.bbox } : undefined);
}
