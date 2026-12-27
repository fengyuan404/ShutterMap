/**
 * 进程内固定窗口限流（Phase 1）：单进程部署足够；可注入时钟/实例便于测试。
 * 键由调用方拼合（如 `login:${ip}:${email}`），不同桶互不影响。
 */
import type { Context } from 'hono';

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

export interface RateLimiter {
  check(key: string, rule: RateLimitRule): RateLimitResult;
  reset(): void;
}

export function createRateLimiter(now: () => number = Date.now): RateLimiter {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return {
    check(key, rule) {
      const t = now();
      let bucket = buckets.get(key);
      if (!bucket || t >= bucket.resetAt) {
        bucket = { count: 0, resetAt: t + rule.windowMs };
        buckets.set(key, bucket);
      }
      if (bucket.count >= rule.limit) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - t) / 1000)),
        };
      }
      bucket.count += 1;
      return { allowed: true };
    },
    reset() {
      buckets.clear();
    },
  };
}

/** 客户端 IP：Caddy 反代会附带 X-Forwarded-For / X-Real-IP；本地/测试回退 local */
export function getClientIp(c: Context): string {
  const xff = c.req.header('x-forwarded-for');
  if (xff) return xff.split(',')[0]?.trim() || 'unknown';
  return c.req.header('x-real-ip')?.trim() || 'local';
}
