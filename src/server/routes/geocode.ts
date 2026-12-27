import { Hono } from 'hono';
import type { Context } from 'hono';
import { parseGeocodeQuery } from '../../shared/api';
import type { AppDeps } from '../mappers';
import type { Geocoder } from '../services/geocoder';
import type { ApiEnv } from '../services/auth';
import { createRateLimiter } from '../services/rateLimit';

export type GeocodeDeps = AppDeps & { geocoder: Geocoder };

const GEOCODE_RULE = { limit: 60, windowMs: 60 * 1000 };

function badQuery(c: Context, message: string): Response {
  return c.json({ error: message }, 400);
}

export function geocodeRoutes(deps: GeocodeDeps) {
  const app = new Hono<ApiEnv>();
  const limiter = deps.rateLimiter ?? createRateLimiter();

  /** 登录后的用户按 id 限流；返回 429 响应或 null（继续处理） */
  const checkLimit = (c: Context<ApiEnv>): Response | null => {
    const user = c.get('user');
    const rl = limiter.check(`geocode:${user.id}`, GEOCODE_RULE);
    if (rl.allowed) return null;
    c.header('Retry-After', String(rl.retryAfterSeconds));
    return c.json({ error: '请求过于频繁，请稍后再试' }, 429);
  };

  // GET /api/geocode?q=&limit=&bbox=minLng,minLat,maxLng,maxLat（bbox=视野软偏置，§7.8）
  app.get('/geocode', async (c) => {
    const limited = checkLimit(c);
    if (limited) return limited;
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
    const limited = checkLimit(c);
    if (limited) return limited;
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
