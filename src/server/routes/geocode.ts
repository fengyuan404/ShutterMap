import { Hono } from 'hono';
import type { Context } from 'hono';
import { parseGeocodeQuery } from '../../shared/api';
import type { AppDeps } from '../mappers';
import type { Geocoder } from '../services/geocoder';

export type GeocodeDeps = AppDeps & { geocoder: Geocoder };

function badQuery(c: Context, message: string): Response {
  return c.json({ error: message }, 400);
}

export function geocodeRoutes(deps: GeocodeDeps) {
  const app = new Hono();

  // GET /api/geocode?q=&limit=&bbox=minLng,minLat,maxLng,maxLat（bbox=视野软偏置，§7.8）
  app.get('/geocode', async (c) => {
    const parsed = parseGeocodeQuery(c.req.query());
    if (!parsed) return badQuery(c, '缺少搜索关键词 q');
    try {
      return c.json(await deps.geocoder.geocode(parsed.q, parsed.limit ?? 6, parsed.bbox ? { bbox: parsed.bbox } : undefined));
    } catch (err) {
      console.error('[geocode]', err);
      return c.json({ error: err instanceof Error ? err.message : '地名搜索失败' }, 502);
    }
  });

  // GET /api/geocode/reverse?lat=&lng=
  app.get('/geocode/reverse', async (c) => {
    const lat = Number(c.req.query('lat'));
    const lng = Number(c.req.query('lng'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return badQuery(c, '缺少合法坐标 lat/lng');
    }
    // 失败时返回空名：反向地名只是表单预填建议，不阻塞建点
    return c.json(await deps.geocoder.reverse(lat, lng));
  });

  return app;
}
