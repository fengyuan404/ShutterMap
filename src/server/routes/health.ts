import { Hono } from 'hono';
import type { AppDeps } from '../mappers';

export function healthRoutes(deps: AppDeps) {
  const app = new Hono();

  // 公开健康检查：不返回全局机位数（多用户后避免泄露；Phase 1 ADR 0004）
  app.get('/health', (c) => c.json({ ok: true, version: deps.version }));

  return app;
}
