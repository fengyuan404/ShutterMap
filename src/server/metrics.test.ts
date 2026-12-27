import { Hono } from 'hono';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SpotDTO } from '../shared/api';
import { createApiApp } from './app';
import { openDatabase } from './db';
import { metricsRoutes } from './routes/metrics';
import type { TestClient } from './testHelpers';
import { registerUser } from './testHelpers';
import { createGeocoder } from './services/geocoder';
import { createMetrics } from './services/metrics';

let dataDir: string;
let db: ReturnType<typeof openDatabase>;

// 每个用例一个全新的临时数据库：业务 gauge 的断言才能写绝对值，用例之间互不耦合
beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-metrics-'));
  db = openDatabase(dataDir);
});

afterEach(() => {
  // Windows 下必须先关库再删临时目录（WAL 文件占用）
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** 新建一套依赖：指标实例也是新的，计数互不影响；defaultMetrics:false 不在测试进程里挂采样器 */
function build() {
  const metrics = createMetrics({ defaultMetrics: false });
  const deps = {
    db,
    mediaDir: path.join(dataDir, 'media'),
    version: 'test',
    geocoder: createGeocoder(() => {
      throw new Error('测试中不应发起真实地名请求');
    }),
    tiandituKey: null,
    metrics,
  };
  return { api: createApiApp(deps), deps };
}

async function createSpot(client: TestClient, over: Record<string, unknown> = {}): Promise<SpotDTO> {
  const res = await client.json('/api/spots', { name: '测试条目', lat: 39.9, lng: 116.46, ...over });
  expect(res.status).toBe(201);
  return (await res.json()) as SpotDTO;
}

/** 指标页里的一行：指标名{标签} 数值 */
interface Sample {
  name: string;
  labels: Record<string, string>;
  value: string;
}

/** 解析 Prometheus 文本格式（跳过 # HELP / # TYPE 注释行） */
function parse(text: string): Sample[] {
  return text.split('\n').flatMap((raw) => {
    const m = /^([a-zA-Z_:][\w:]*)(?:\{(.*)\})? (\S+)$/.exec(raw.trim());
    if (!m) return [];
    const labels: Record<string, string> = {};
    for (const [, key, value] of m[2]?.matchAll(/(\w+)="([^"]*)"/g) ?? []) labels[key] = value;
    return [{ name: m[1], labels, value: m[3] }];
  });
}

/** 取一条样本的数值；标签按「包含」匹配、顺序无关 */
function pick(samples: Sample[], name: string, labels: Record<string, string>): string | undefined {
  return samples.find(
    (s) => s.name === name && Object.entries(labels).every(([k, v]) => s.labels[k] === v),
  )?.value;
}

/** 抓一次 /metrics：顺带断言状态码与 Content-Type（Prometheus 靠它识别文本格式版本） */
async function scrape(deps: ReturnType<typeof build>['deps']): Promise<Sample[]> {
  const res = await metricsRoutes(deps).request('/metrics');
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('text/plain; version=0.0.4; charset=utf-8');
  return parse(await res.text());
}

describe('GET /metrics（§7.20：Prometheus 抓取端点）', () => {
  it('空库：格式合法，类型声明齐全，业务 gauge 为 0（两种 kind 都有序列）', async () => {
    const { deps } = build();
    const res = await metricsRoutes(deps).request('/metrics');
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/plain; version=0.0.4; charset=utf-8');
    for (const line of [
      '# TYPE http_requests_total counter',
      '# TYPE http_request_duration_seconds histogram',
      '# TYPE shuttermap_spots gauge',
      '# TYPE shuttermap_photos gauge',
      '# TYPE shuttermap_media_bytes gauge',
    ]) {
      expect(text).toContain(line);
    }
    const samples = parse(text);
    // 没有数据的类型也保留序列：面板上不会缺一条线
    expect(pick(samples, 'shuttermap_spots', { kind: 'spot' })).toBe('0');
    expect(pick(samples, 'shuttermap_spots', { kind: 'area' })).toBe('0');
    expect(pick(samples, 'shuttermap_photos', {})).toBe('0');
    expect(pick(samples, 'shuttermap_media_bytes', {})).toBe('0');
  });

  it('请求后计数：请求数 counter 与耗时 histogram 各记账一次', async () => {
    const { api, deps } = build();
    const client = await registerUser(api, db);
    await createSpot(client);
    await createSpot(client, { kind: 'area', name: '测试区域' });
    await api.request('/api/health');
    const samples = await scrape(deps);
    expect(pick(samples, 'http_requests_total', { method: 'POST', route: '/api/spots', status: '201' })).toBe('2');
    expect(pick(samples, 'http_requests_total', { method: 'GET', route: '/api/health', status: '200' })).toBe('1');
    expect(
      pick(samples, 'http_request_duration_seconds_count', { method: 'POST', route: '/api/spots' }),
    ).toBe('2');
    // 耗时非负（秒）；直方图的 _sum 是累计耗时
    expect(
      Number(pick(samples, 'http_request_duration_seconds_sum', { route: '/api/spots' })),
    ).toBeGreaterThanOrEqual(0);
  });

  it('route 标签是路由模板而非真实 URL（防标签基数爆炸）', async () => {
    const { api, deps } = build();
    const client = await registerUser(api, db);
    const spot = await createSpot(client);
    // 本项目没有 GET /api/spots/:id（详情取自列表数据），带 :id 的读改接口是 PATCH
    const res = await client.json(`/api/spots/${spot.id}`, { name: '改名' }, 'PATCH');
    expect(res.status).toBe(200);
    const samples = await scrape(deps);
    expect(
      pick(samples, 'http_requests_total', { method: 'PATCH', route: '/api/spots/:id', status: '200' }),
    ).toBe('1');
    expect(samples.some((s) => s.labels.route?.includes(spot.id))).toBe(false);
  });

  it('未匹配的 /api 路径落到 JSON 404 兜底，记为 route=/api/* status=404', async () => {
    const { api, deps } = build();
    const client = await registerUser(api, db);
    expect((await client.request('/api/nope')).status).toBe(404);
    const samples = await scrape(deps);
    expect(pick(samples, 'http_requests_total', { method: 'GET', route: '/api/*', status: '404' })).toBe('1');
  });

  it('业务 gauge 跟随数据：回收站条目不计、回收站机位的照片与文件仍计入、磁盘字节准确', async () => {
    const { api, deps } = build();
    const client = await registerUser(api, db);
    const spot = await createSpot(client);
    db.prepare(
      `INSERT INTO photos (id, spot_id, caption, file_original, file_web, file_thumb, width, height, taken_at, exif, created_at)
       VALUES (?, ?, '', NULL, 'm1.webp', 'm1_thumb.webp', NULL, NULL, NULL, '{}', ?)`,
    ).run('metrics-photo-1', spot.id, new Date().toISOString());
    writeFileSync(path.join(dataDir, 'media', 'thumbs', 'm1_thumb.webp'), Buffer.alloc(1234));

    let samples = await scrape(deps);
    expect(pick(samples, 'shuttermap_spots', { kind: 'spot' })).toBe('1');
    expect(pick(samples, 'shuttermap_photos', {})).toBe('1');
    expect(pick(samples, 'shuttermap_media_bytes', {})).toBe('1234');

    // 软删除进回收站（V2-2）：条目数减一，照片记录与文件保留，照片数与磁盘占用不变
    expect((await client.request(`/api/spots/${spot.id}`, { method: 'DELETE' })).status).toBe(204);
    samples = await scrape(deps);
    expect(pick(samples, 'shuttermap_spots', { kind: 'spot' })).toBe('0');
    expect(pick(samples, 'shuttermap_photos', {})).toBe('1');
    expect(pick(samples, 'shuttermap_media_bytes', {})).toBe('1234');
  });

  it('处理器抛异常：记为 status=500（onError 兜底与异常穿透两条路径都覆盖）', async () => {
    const { deps } = build();
    const metrics = deps.metrics;

    // 路径一：Error 被 onError 兜成 500 响应，next() 正常返回，按响应状态码记账
    const caught = new Hono();
    caught.onError((err, c) => c.json({ error: err.message }, 500));
    caught.use('/api/*', metrics.instrument);
    caught.get('/api/boom', () => {
      throw new Error('boom');
    });
    expect((await caught.request('/api/boom')).status).toBe(500);

    // 路径二：非 Error 的异常会穿过 onError，由中间件先按 500 记账再原样抛回
    const escaped = new Hono();
    escaped.use('/api/*', metrics.instrument);
    escaped.get('/api/boom2', () => {
      throw 'not-an-error';
    });
    await expect(escaped.request('/api/boom2')).rejects.toBe('not-an-error');

    const samples = await scrape(deps);
    expect(pick(samples, 'http_requests_total', { route: '/api/boom', status: '500' })).toBe('1');
    expect(pick(samples, 'http_requests_total', { route: '/api/boom2', status: '500' })).toBe('1');
  });
});
