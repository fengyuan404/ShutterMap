import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import type { AppDeps } from './mappers';
import { createApiApp } from './app';
import { openDatabase, resolvePaths } from './db';
import { metricsRoutes } from './routes/metrics';
import { createGeocoder } from './services/geocoder';
import { createMetrics } from './services/metrics';

const require = createRequire(import.meta.url);
const { version } = require('../../package.json') as { version: string };

const paths = resolvePaths();
const db = openDatabase();

// 天地图 Key 只存服务端（§7.1），瓦片模板经 GET /api/config 下发；空串视为未配置
const tiandituKey = process.env.SHUTTERMAP_TIANDITU_KEY?.trim() || null;
// 演示实例（§7.18）：SHUTTERMAP_DEMO=1/true 时下发 demoMode，前端渲染「数据每日重置」横幅；
// 个人部署不设该变量 → false → 界面与本地完全一致
const demoMode = ['1', 'true'].includes((process.env.SHUTTERMAP_DEMO ?? '').trim().toLowerCase());

const metrics = createMetrics();
const deps: AppDeps = {
  db,
  mediaDir: paths.mediaDir,
  version,
  geocoder: createGeocoder(),
  tiandituKey,
  demoMode,
  metrics,
};

const app = new Hono();
app.route('/', createApiApp(deps));

// /media/{originals,web,thumbs}/... → data/media/...（§7.4）
const MIME: Record<string, string> = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.svg': 'image/svg+xml',
};
app.get('/media/*', async (c) => {
  const rel = c.req.path.replace(/^\/media\//, '');
  const file = path.resolve(paths.mediaDir, rel);
  if (!file.startsWith(paths.mediaDir + path.sep)) {
    return c.json({ error: 'Not Found' }, 404);
  }
  try {
    const buf = await fs.promises.readFile(file);
    return c.body(new Uint8Array(buf), 200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      // 文件名含 nanoid，内容不变，可长期缓存
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
  } catch {
    return c.json({ error: 'Not Found' }, 404);
  }
});

// 静态托管 SPA 产物（生产模式；dev 由 Vite 5173 提供，此处 404 无碍）
app.use('*', serveStatic({ root: './dist' }));
app.get('*', (c) => {
  const index = path.join(process.cwd(), 'dist', 'index.html');
  if (fs.existsSync(index)) return c.html(fs.readFileSync(index, 'utf8'));
  return c.json({ error: '前端产物未构建：先 pnpm build，或开发模式访问 http://localhost:5173' }, 404);
});

const port = Number(process.env.PORT ?? 3001);
serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`ShutterMap v${version} 已启动 → http://localhost:${info.port}`);
  console.log(`数据目录：${paths.dataDir}（整目录拷贝即备份）`);
});

// 指标端点（§7.20）：独立端口 + 默认只监听本机回环。
// 业务端口 3001 经 Caddy 对公网转发，而指标是内部信息，所以不与业务共用端口；
// Docker 内设 SHUTTERMAP_METRICS_HOST=0.0.0.0 并只 expose 不映射——Prometheus 容器经 compose
// 内网抓取，Caddy 不认识这个端口，公网仍不可达。
const metricsApp = new Hono();
metricsApp.route('/', metricsRoutes({ ...deps, metrics }));
const metricsHost = process.env.SHUTTERMAP_METRICS_HOST?.trim() || '127.0.0.1';
const metricsPort = Number(process.env.SHUTTERMAP_METRICS_PORT ?? 9101);
const metricsServer = serve({ fetch: metricsApp.fetch, port: metricsPort, hostname: metricsHost }, (info) => {
  console.log(`指标端点 → http://${metricsHost}:${info.port}/metrics`);
});
// 辅助端口起不来（如被占用）只告警、不拖垮主服务：表现为 Prometheus 侧该目标 DOWN，可见可查
metricsServer.on('error', (err) => {
  console.error(`[metrics] 指标端点启动失败（${metricsHost}:${metricsPort}）：${err.message}`);
});
