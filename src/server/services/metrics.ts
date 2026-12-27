import {
  Counter,
  Gauge,
  Histogram,
  Registry,
  collectDefaultMetrics,
  prometheusContentType,
} from '@prometheus-io/client';
import { createMiddleware } from 'hono/factory';
import type { Context, MiddlewareHandler } from 'hono';
import { routePath } from 'hono/route';
import type { Database } from 'better-sqlite3';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { SPOT_KINDS } from '../../shared/types';
import { normalizeSpotKind } from '../mappers';

/**
 * Prometheus 指标（§7.20）。
 *
 * 三类指标：
 * - 进程默认指标（由客户端库采集）：进程 CPU/内存、V8 堆、GC、事件循环延迟等；
 * - HTTP 指标（中间件打点）：/api/* 的请求数与耗时分布；
 * - 业务指标（抓取时现算）：库内条目数、照片数、样张磁盘占用。
 *
 * 客户端库只负责「记账 + 输出文本」，不负责对外提供 HTTP 端点——端点在 routes/metrics.ts，
 * 由 index.ts 挂在独立端口上。
 */
export type MailMetricType = 'verify' | 'reset' | 'change_email';
export type MailMetricResult = 'sent' | 'failed' | 'not_configured';

export interface Metrics {
  /** Hono 中间件：给 /api/* 请求计时打点（须注册在业务路由之前） */
  instrument: MiddlewareHandler;
  /** 输出 Prometheus 文本格式，供 GET /metrics 直接返回 */
  render: () => Promise<{ body: string; contentType: string }>;
  /** 刷新业务 gauge：抓取前查库计数、扫样张目录 */
  collectBusiness: (db: Database, mediaDir: string) => Promise<void>;
  /** 事务性邮件发送结果打点（Phase 3B）；可选——测试/脚本的 fake 可不实现 */
  recordMail?: (type: MailMetricType, result: MailMetricResult) => void;
}

export interface MetricsOptions {
  /**
   * 是否采集进程默认指标。测试传 false——默认指标会在进程里挂事件循环采样器，
   * 测试用例只需要验证自定义指标的记账逻辑。
   */
  defaultMetrics?: boolean;
}

export function createMetrics(opts: MetricsOptions = {}): Metrics {
  // 独立注册表而非库的全局默认：格式固定为 Prometheus 文本格式（不用 OpenMetrics），
  // 且多个实例互不串扰（每个测试用例可以各建一个）
  const registry = new Registry(prometheusContentType);
  if (opts.defaultMetrics !== false) collectDefaultMetrics({ register: registry });

  // 命名约定：counter 以 _total 结尾、gauge 不带；时间单位统一秒（Prometheus 命名最佳实践）
  const httpRequestsTotal = new Counter({
    name: 'http_requests_total',
    help: 'API 请求累计数（按路由模板与 HTTP 状态码）',
    labelNames: ['method', 'route', 'status'] as const,
    registers: [registry],
  });
  const httpDuration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'API 请求耗时分布（秒）',
    labelNames: ['method', 'route'] as const,
    // 覆盖毫秒级 JSON 接口到秒级的照片上传/压缩；超出 10s 落入 +Inf 桶
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [registry],
  });
  const spots = new Gauge({
    name: 'shuttermap_spots',
    help: '未删除的条目数（kind：spot=机位 / area=区域）',
    labelNames: ['kind'] as const,
    registers: [registry],
  });
  const photos = new Gauge({
    name: 'shuttermap_photos',
    help: '样张照片数（回收站机位的照片文件仍在，故一并计入）',
    registers: [registry],
  });
  const mediaBytes = new Gauge({
    name: 'shuttermap_media_bytes',
    help: '样张三档图片占用的磁盘字节数',
    registers: [registry],
  });
  const mailSentTotal = new Counter({
    name: 'shuttermap_mail_sent_total',
    help: '事务性邮件发送结果（type：verify=邮箱验证 / reset=重置密码 / change_email=修改邮箱确认）',
    labelNames: ['type', 'result'] as const,
    registers: [registry],
  });

  const observeRequest = (c: Context, status: number, start: bigint): void => {
    // route 取「路由模板」（如 /api/spots/:id）而不是真实 URL：真实 URL 里的机位 id 每个都是新值，
    // 会让指标序列随数据量无限膨胀（标签基数爆炸）。routePath 取「当前执行到的路由」，
    // 必须在 next() 之后调用；不能取最后一个匹配项——JSON 404 兜底处理器同样匹配所有 /api 路径
    const labels = { method: c.req.method, route: routePath(c) };
    httpDuration.observe(labels, Number(process.hrtime.bigint() - start) / 1e9);
    httpRequestsTotal.inc({ ...labels, status: String(status) });
  };

  const instrument = createMiddleware(async (c, next) => {
    // 单调时钟：不受系统时间调整影响
    const start = process.hrtime.bigint();
    try {
      await next();
    } catch (err) {
      // 处理器抛出的异常通常已被 onError 兜成 500 响应（next 正常返回）；走到这里说明异常
      // 穿透了出来，先按 500 记账再原样抛回，由更外层的 onError 生成响应
      observeRequest(c, 500, start);
      throw err;
    }
    observeRequest(c, c.res.status, start);
  });

  const collectBusiness = async (db: Database, mediaDir: string): Promise<void> => {
    // 两种 kind 都先置 0：没有数据的类型也保留序列，面板上不会缺一条线
    for (const kind of SPOT_KINDS) spots.set({ kind }, 0);
    const byKind = db
      .prepare('SELECT kind, COUNT(*) AS n FROM spots WHERE deleted_at IS NULL GROUP BY kind')
      .all() as Array<{ kind: string; n: number }>;
    for (const row of byKind) spots.set({ kind: normalizeSpotKind(row.kind) }, row.n);
    const photoCount = db.prepare('SELECT COUNT(*) AS n FROM photos').get() as { n: number };
    photos.set(photoCount.n);
    mediaBytes.set(await dirBytes(mediaDir));
  };

  return {
    instrument,
    render: async () => ({ body: await registry.metrics(), contentType: registry.contentType }),
    collectBusiness,
    recordMail: (type, result) => mailSentTotal.inc({ type, result }),
  };
}

/** 目录下所有文件的大小之和（递归；样张目录没有符号链接） */
async function dirBytes(dir: string): Promise<number> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  let total = 0;
  for (const entry of entries) {
    if (entry.isFile()) total += (await stat(path.join(entry.parentPath, entry.name))).size;
  }
  return total;
}
