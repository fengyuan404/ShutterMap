import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from './db';
import { createApiApp } from './app';
import type { ApiApp, TestClient } from './testHelpers';
import { registerUser } from './testHelpers';
import { createGeocoder } from './services/geocoder';
import { readZip } from './services/zip';
import type { SpotDTO } from '../shared/api';

let dataDir: string;
let app: ApiApp;
let db: ReturnType<typeof openDatabase>;
let client: TestClient;
let other: TestClient;

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-export-test-'));
  db = openDatabase(dataDir);
  app = createApiApp({
    db,
    mediaDir: path.join(dataDir, 'media'),
    version: 'test',
    geocoder: createGeocoder(() => {
      throw new Error('测试中不应发起真实地名请求');
    }),
    tiandituKey: null,
  });
  client = await registerUser(app, db);
  other = await registerUser(app, db);
});

afterAll(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

async function createSpot(over: Record<string, unknown> = {}, as: TestClient = client): Promise<SpotDTO> {
  const body = { name: '导出机位', lat: 34.81, lng: 113.68, ...over };
  const res = await as.json('/api/spots', body);
  expect(res.status).toBe(201);
  return (await res.json()) as SpotDTO;
}

async function exportSheet(
  path: string,
  as: TestClient = client,
): Promise<{ res: Response; sheet1: string; buf: Buffer }> {
  const res = await as.request(path);
  const buf = Buffer.from(await res.arrayBuffer());
  const sheet1 = readZip(buf)
    .find((e) => e.name === 'xl/worksheets/sheet1.xml')!
    .data.toString('utf8');
  return { res, sheet1, buf };
}

describe('GET /api/export（契约 §6.1 / §7.14；Phase 1 仅导出本人机位）', () => {
  it('未登录 → 401', async () => {
    const res = await app.request('/api/export?format=amap');
    expect(res.status).toBe(401);
  });

  it('format=amap：200 + xlsx 类型 + attachment 文件名 + zip 魔数 + 内容含机位与 GCJ-02 坐标', async () => {
    await createSpot({
      name: '导出甲',
      directionsDeg: [90],
      focalMin: 24,
      focalMax: 70,
      tags: ['城市'],
      notes: '备注A',
      visitStatus: 'shot',
    });
    await createSpot({ name: '导出乙' });

    const { res, sheet1, buf } = await exportSheet('/api/export?format=amap');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="shuttermap-amap-\d{8}-\d{4}\.xlsx"$/);
    expect(buf[0]).toBe(0x50); // P
    expect(buf[1]).toBe(0x4b); // K
    expect(sheet1).toContain('导出甲');
    expect(sheet1).toContain('导出乙');
    expect(sheet1).toContain('朝向：东90°');
    expect(sheet1).toContain('>5<'); // shot → 颜色 5（金）
    expect(sheet1).toContain('>ShutterMap<'); // 文件夹默认值
    // 官方模板示例行不残留
    expect(sheet1).not.toContain('上门修水管');
  });

  it('ids 过滤：只导指定机位', async () => {
    const a = await createSpot({ name: '过滤甲' });
    await createSpot({ name: '过滤乙' });
    const { sheet1 } = await exportSheet(`/api/export?format=amap&ids=${a.id}`);
    expect(sheet1).toContain('过滤甲');
    expect(sheet1).not.toContain('过滤乙');
  });

  it('folder 参数写入文件夹列', async () => {
    await createSpot({ name: '文件夹甲' });
    const { sheet1 } = await exportSheet('/api/export?format=amap&folder=ShutterMap%2F杭州行');
    expect(sheet1).toContain('ShutterMap/杭州行');
  });

  it('软删除机位不出现在导出', async () => {
    const dead = await createSpot({ name: '回收站不导出' });
    const del = await client.request(`/api/spots/${dead.id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    const { sheet1 } = await exportSheet('/api/export?format=amap');
    expect(sheet1).not.toContain('回收站不导出');
  });

  it('隔离：导出只包含自己的机位，别人的 ids 也导不到', async () => {
    const mine = await createSpot({ name: '我的导出' });
    const theirs = await createSpot({ name: '他人机位' }, other);

    const { sheet1 } = await exportSheet('/api/export?format=amap');
    expect(sheet1).toContain('我的导出');
    expect(sheet1).not.toContain('他人机位');

    // 他人导出不含我的机位；用自己的话只能导出自己的（ids 指向他人机位 → 400 无可导出）
    const { sheet1: otherSheet } = await exportSheet('/api/export?format=amap', other);
    expect(otherSheet).not.toContain('我的导出');
    expect(otherSheet).toContain('他人机位');
    const res = await other.request(`/api/export?format=amap&ids=${mine.id}`);
    expect(res.status).toBe(400);
    expect(theirs.id).toBeTruthy();
  });

  it('反例：format 缺失/非法 → 400 { error }', async () => {
    const missing = await client.request('/api/export');
    expect(missing.status).toBe(400);
    const bad = await client.request('/api/export?format=geojson');
    expect(bad.status).toBe(400);
    const body = (await bad.json()) as { error: string };
    expect(typeof body.error).toBe('string');
  });

  it('反例：ids 全部不存在 → 400 没有可导出的机位', async () => {
    const res = await client.request('/api/export?format=amap&ids=nonexist1');
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain('没有可导出的机位');
  });
});
