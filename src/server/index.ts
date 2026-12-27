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
import { deleteExpiredEmailCodes } from './services/emailCodes';
import { deleteExpiredEmailTokens } from './services/emailTokens';
import { createMailerFromEnv, describeMailerSetup } from './services/mailer';
import { createGeocoder } from './services/geocoder';
import { createMetrics } from './services/metrics';
import { resolveEmailVerificationRequired } from './services/auth';
import { resolveStandardBasemapEnabled } from './services/config';
import { DEFAULT_SESSION_DAYS, DEFAULT_TRASH_KEEP_PER_USER } from './services/session';

const require = createRequire(import.meta.url);
const { version } = require('../../package.json') as { version: string };

const paths = resolvePaths();
const db = openDatabase();
deleteExpiredEmailTokens(db); // Phase 3B：启动时清掉过期/已用邮箱令牌（无需定时任务）
deleteExpiredEmailCodes(db); // 启动时清掉过期邮箱验证码

// 天地图 Key 只存服务端（§7.1），瓦片模板经 GET /api/config 下发；空串视为未配置
const tiandituKey = process.env.SHUTTERMAP_TIANDITU_KEY?.trim() || null;

const parsePositiveInt = (raw: string | undefined, fallback: number, min = 1): number => {
  if (!raw?.trim()) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min ? Math.floor(n) : fallback;
};

const sessionDays = parsePositiveInt(process.env.SHUTTERMAP_SESSION_DAYS, DEFAULT_SESSION_DAYS);
const trashKeepPerUser = parsePositiveInt(
  process.env.SHUTTERMAP_TRASH_KEEP_PER_USER,
  DEFAULT_TRASH_KEEP_PER_USER,
);
const cookieSecureRaw = process.env.SHUTTERMAP_COOKIE_SECURE?.trim().toLowerCase();
const cookieSecure =
  cookieSecureRaw && cookieSecureRaw.length > 0
    ? ['1', 'true', 'yes'].includes(cookieSecureRaw)
    : process.env.NODE_ENV === 'production';

// 邮件通道（Phase 3B）：SMTP（nodemailer）配置全部来自环境变量；未配置时按环境降级
const publicUrl = process.env.SHUTTERMAP_PUBLIC_URL?.trim() || undefined;
const mailer = createMailerFromEnv(process.env);
// 邮箱验证开关（Phase 3B）：本地非生产默认关闭（注册即登录）；生产默认开启；可用环境变量显式覆盖
const emailVerificationRequired = resolveEmailVerificationRequired(process.env);
// 标准底图（OSM）开关：本地非生产默认显示；生产默认隐藏（仅天地图/卫星）；可用环境变量显式覆盖
const standardBasemapEnabled = resolveStandardBasemapEnabled(process.env);

const metrics = createMetrics();
const deps: AppDeps = {
  db,
  mediaDir: paths.mediaDir,
  version,
  geocoder: createGeocoder(),
  tiandituKey,
  sessionDays,
  cookieSecure,
  trashKeepPerUser,
  metrics,
  mailer,
  publicUrl,
  emailVerificationRequired,
  standardBasemapEnabled,
};

const app = new Hono();
app.route('/', createApiApp(deps));

// 公开静态 /media/* 已移除（Phase 1）：媒体走受保护端点 /api/media/:photoId/:variant。
// 显式返回 404，避免落入下方 SPA fallback 返回 index.html。
app.all('/media/*', (c) => c.json({ error: '接口不存在' }, 404));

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
  console.log(`数据目录：${paths.dataDir}`);
  console.log(`邮箱验证：${emailVerificationRequired ? '开启（强制验证）' : '关闭（本地免验证模式）'}`);
  console.log(`标准底图：${standardBasemapEnabled ? '显示' : '隐藏（仅天地图/卫星）'}`);
  if (emailVerificationRequired) console.log(describeMailerSetup(process.env, mailer.kind));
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
