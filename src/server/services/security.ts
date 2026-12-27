/**
 * 基础安全中间件（Phase 1）：同源/CSRF 校验与基础安全响应头。
 * 跨站非 GET 请求（尤其是带 cookie 的写操作）必须被拒绝。
 */
import { createMiddleware } from 'hono/factory';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** 归一化 host/port 比较（忽略 http/https 默认端口差异；host 必填、originHost 来自 URL 已归一） */
function normalizeHostPort(rawHost: string): string | null {
  try {
    const u = new URL(`http://${rawHost}`);
    const port = u.port === '80' || u.port === '443' ? '' : u.port;
    return `${u.hostname.toLowerCase()}${port ? `:${port}` : ''}`;
  } catch {
    return null;
  }
}

function originHostPort(origin: string): string | null {
  try {
    const u = new URL(origin);
    return `${u.hostname.toLowerCase()}${u.port ? `:${u.port}` : ''}`;
  } catch {
    return null;
  }
}

export const originCheck = createMiddleware(async (c, next) => {
  if (SAFE_METHODS.has(c.req.method.toUpperCase())) return next();

  const secFetchSite = c.req.header('sec-fetch-site');
  if (secFetchSite && !['same-origin', 'same-site', 'none'].includes(secFetchSite)) {
    return c.json({ error: '跨站请求被拒绝' }, 403);
  }

  const origin = c.req.header('origin');
  if (origin) {
    const originHost = originHostPort(origin);
    const forwardedHost = c.req.header('x-forwarded-host');
    const rawHost =
      forwardedHost?.split(',')[0]?.trim() ||
      c.req.header('host') ||
      new URL(c.req.url).host;
    const reqHost = normalizeHostPort(rawHost);
    if (!originHost || !reqHost || originHost !== reqHost) {
      return c.json({ error: '请求来源校验失败' }, 403);
    }
  }
  await next();
});

export const securityHeaders = createMiddleware(async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  const proto = c.req.header('x-forwarded-proto');
  if (proto === 'https' || c.req.url.startsWith('https://')) {
    c.header('Strict-Transport-Security', 'max-age=15552000');
  }
});
