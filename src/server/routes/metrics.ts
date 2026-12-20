import { Hono } from 'hono';
import type { AppDeps } from '../mappers';
import type { Metrics } from '../services/metrics';

/** 指标路由的依赖：metrics 在 AppDeps 里是可选的（测试可不注入），但本路由必须有 */
type MetricsDeps = AppDeps & { metrics: Metrics };

/**
 * GET /metrics —— Prometheus 抓取端点（§7.20）。
 *
 * 挂在独立端口的应用上（index.ts），不进 /api 命名空间、不经 Caddy 转发：
 * 指标是内部信息，只让 Prometheus 取得到。它也不是前端消费的 JSON 接口，
 * 因此不属于 shared/api.ts 的客户端契约。
 */
export function metricsRoutes(deps: MetricsDeps) {
  const app = new Hono();

  app.get('/metrics', async (c) => {
    // 业务 gauge 在抓取时现算：不在每次写操作后维护，对业务代码零侵入
    await deps.metrics.collectBusiness(deps.db, deps.mediaDir);
    const { body, contentType } = await deps.metrics.render();
    return c.body(body, 200, { 'Content-Type': contentType });
  });

  return app;
}
