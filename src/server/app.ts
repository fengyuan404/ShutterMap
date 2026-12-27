import { Hono } from 'hono';
import type { AppDeps } from './mappers';
import { healthRoutes } from './routes/health';
import { configRoutes } from './routes/config';
import { authRoutes } from './routes/auth';
import { spotRoutes } from './routes/spots';
import { geocodeRoutes } from './routes/geocode';
import { photoRoutes } from './routes/photos';
import { mediaRoutes } from './routes/media';
import { meRoutes } from './routes/me';
import { exportRoutes } from './routes/export';
import { groupRoutes } from './routes/groups';
import { shareRoutes } from './routes/shares';
import { authMiddleware } from './services/auth';
import type { ApiEnv } from './services/auth';
import { originCheck, securityHeaders } from './services/security';

/** 纯 API 应用（无静态托管），便于内存内冒烟测试（§6.4） */
export function createApiApp(deps: AppDeps): Hono<ApiEnv> {
  const app = new Hono<ApiEnv>();
  app.onError((err, c) => {
    console.error('[api]', err);
    return c.json({ error: '服务器内部错误' }, 500);
  });

  // 请求指标（§7.20）：中间件必须注册在业务路由之前才能给它们计时；
  // 未注入 metrics（测试/独立脚本）时不挂，请求路径零开销
  if (deps.metrics) app.use('/api/*', deps.metrics.instrument);
  // 基础安全响应头 + 跨站请求校验 + 登录态（公开端点白名单见 services/auth.ts）
  app.use('/api/*', securityHeaders);
  app.use('/api/*', originCheck);
  app.use('/api/*', authMiddleware(deps));

  app.route('/api', healthRoutes(deps));
  app.route('/api', configRoutes(deps));
  app.route('/api', authRoutes(deps));
  app.route('/api', spotRoutes(deps));
  app.route('/api', geocodeRoutes(deps));
  app.route('/api', photoRoutes(deps));
  app.route('/api', mediaRoutes(deps));
  app.route('/api', meRoutes(deps));
  app.route('/api', exportRoutes(deps));
  app.route('/api', groupRoutes(deps));
  app.route('/api', shareRoutes(deps));

  // 未匹配的 /api/* 统一返回 JSON 404（契约 §6.3）
  app.all('/api/*', (c) => c.json({ error: '接口不存在' }, 404));
  return app;
}
