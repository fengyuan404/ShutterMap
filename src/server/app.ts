import { Hono } from 'hono';
import type { AppDeps } from './mappers';
import { healthRoutes } from './routes/health';
import { spotRoutes } from './routes/spots';
import { geocodeRoutes } from './routes/geocode';

/** 纯 API 应用（无静态托管），便于内存内冒烟测试（§6.4） */
export function createApiApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.onError((err, c) => {
    console.error('[api]', err);
    return c.json({ error: '服务器内部错误' }, 500);
  });

  app.route('/api', healthRoutes(deps));
  app.route('/api', spotRoutes(deps));
  app.route('/api', geocodeRoutes(deps));
  // M2: photoRoutes(deps)（/api/photos/:id 与 /api/spots/:id/photos）

  // 未匹配的 /api/* 统一返回 JSON 404（契约 §6.3）
  app.all('/api/*', (c) => c.json({ error: '接口不存在' }, 404));
  return app;
}
