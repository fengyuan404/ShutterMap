import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Hono } from 'hono';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from './db';
import { createApiApp } from './app';
import { createGeocoder } from './services/geocoder';
import type { SpotDTO } from '../shared/api';
import type { HealthResponse } from '../shared/api';

let dataDir: string;
let app: Hono;
let db: ReturnType<typeof openDatabase>;

beforeAll(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-test-'));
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
});

afterAll(() => {
  // Windows 下必须先关库再删临时目录（WAL 文件占用）
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json' },
});

async function createSpot(over: Record<string, unknown> = {}): Promise<SpotDTO> {
  const body = { name: '测试机位', lat: 39.9, lng: 116.46, ...over };
  const res = await app.request('/api/spots', json(body));
  expect(res.status).toBe(201);
  return (await res.json()) as SpotDTO;
}

describe('GET /api/health（契约 §6.1）', () => {
  it('返回 ok/version/spotCount', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as HealthResponse;
    expect(body.ok).toBe(true);
    expect(body.version).toBe('test');
    expect(typeof body.spotCount).toBe('number');
  });
});

describe('POST /api/spots', () => {
  it('正例：201，返回 SpotDTO 结构', async () => {
    const spot = await createSpot({
      name: '国贸桥东南角天桥',
      directionDeg: 265,
      focalMin: 70,
      focalMax: 200,
      tags: ['城市', '日落'],
      notes: '蓝调时刻车流最佳',
    });
    expect(spot.id).toHaveLength(8);
    expect(spot).toMatchObject({
      name: '国贸桥东南角天桥',
      directionDeg: 265,
      focalMin: 70,
      focalMax: 200,
      tags: ['城市', '日落'],
      coverPhotoId: null,
      coverThumbUrl: null,
      photoCount: 0,
    });
    expect(new Date(spot.createdAt).toISOString()).toBe(spot.createdAt);
  });

  it('name 缺省 → 空串（展示为未命名机位）', async () => {
    const spot = await createSpot({ name: undefined });
    expect(spot.name).toBe('');
  });

  it('反例：纬度越界 → 400 { error }', async () => {
    const res = await app.request('/api/spots', json({ lat: 123, lng: 116 }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(typeof body.error).toBe('string');
  });

  it('反例：非 JSON body → 400', async () => {
    const res = await app.request('/api/spots', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'not-json',
    });
    expect(res.status).toBe(400);
  });
});

describe('GET /api/spots', () => {
  it('返回列表且筛选参数生效（dirSectors 环形）', async () => {
    const before = (await (await app.request('/api/spots')).json()) as SpotDTO[];
    const west = await createSpot({ name: '环形西侧', directionDeg: 350 });
    await createSpot({ name: '环形东侧', directionDeg: 90 });

    const all = (await (await app.request('/api/spots')).json()) as SpotDTO[];
    expect(all.length).toBe(before.length + 2);

    // 350° 落在 N 扇区（337.5–22.5）
    const north = (await (await app.request('/api/spots?dirSectors=N')).json()) as SpotDTO[];
    expect(north.some((s) => s.id === west.id)).toBe(true);
    expect(north.some((s) => s.name === '环形东侧')).toBe(false);

    const filtered = (await (await app.request('/api/spots?q=环形东侧')).json()) as SpotDTO[];
    expect(filtered).toHaveLength(1);
    expect(filtered[0].name).toBe('环形东侧');
  });
});

describe('PATCH /api/spots/:id', () => {
  it('正例：部分字段更新', async () => {
    const spot = await createSpot();
    const res = await app.request(`/api/spots/${spot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ directionDeg: 10, tags: ['日出'] }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(200);
    const updated = (await res.json()) as SpotDTO;
    expect(updated).toMatchObject({ directionDeg: 10, tags: ['日出'], name: '测试机位' });
    expect(updated.updatedAt >= spot.updatedAt).toBe(true);
  });

  it('反例：朝向越界 → 400', async () => {
    const spot = await createSpot();
    const res = await app.request(`/api/spots/${spot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ directionDeg: 360 }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(400);
  });

  it('反例：不存在 → 404', async () => {
    const res = await app.request('/api/spots/nope0000', {
      method: 'PATCH',
      body: JSON.stringify({ name: 'x' }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/spots/:id', () => {
  it('正例：204 后列表移除；再删 → 404', async () => {
    const spot = await createSpot();
    const del = await app.request(`/api/spots/${spot.id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    const all = (await (await app.request('/api/spots')).json()) as SpotDTO[];
    expect(all.find((s) => s.id === spot.id)).toBeUndefined();

    const again = await app.request(`/api/spots/${spot.id}`, { method: 'DELETE' });
    expect(again.status).toBe(404);
  });
});

describe('未知接口', () => {
  it('/api/xxx → 404 { error }', async () => {
    const res = await app.request('/api/xxx');
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string };
    expect(typeof body.error).toBe('string');
  });
});

describe('回收站（软删除，契约 §6.1 V2-2）', () => {
  it('DELETE 后默认列表不可见、?deleted=1 可见（含 deletedAt）、restore 回归', async () => {
    const spot = await createSpot({ name: '回收站测试' });
    const del = await app.request(`/api/spots/${spot.id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);

    const active = (await (await app.request('/api/spots')).json()) as SpotDTO[];
    expect(active.find((s) => s.id === spot.id)).toBeUndefined();

    const trash = (await (await app.request('/api/spots?deleted=1')).json()) as SpotDTO[];
    const trashed = trash.find((s) => s.id === spot.id);
    expect(trashed).toBeDefined();
    expect(trashed!.deletedAt).toBeTruthy();

    const res = await app.request(`/api/spots/${spot.id}/restore`, { method: 'POST' });
    expect(res.status).toBe(200);
    const restored = (await res.json()) as SpotDTO;
    expect(restored.deletedAt).toBeNull();
    const active2 = (await (await app.request('/api/spots')).json()) as SpotDTO[];
    expect(active2.find((s) => s.id === spot.id)).toBeDefined();
  });

  it('restore 反例：不在回收站 → 404', async () => {
    const spot = await createSpot({ name: '未删除机位' });
    const res = await app.request(`/api/spots/${spot.id}/restore`, { method: 'POST' });
    expect(res.status).toBe(404);
  });

  it('purge：记录与照片文件真删，restore 404；重复 purge → 404', async () => {
    const spot = await createSpot({ name: '彻底删除测试' });
    // 直接造一条照片记录 + 文件（purge 应清掉）
    const mediaDir = path.join(dataDir, 'media');
    const rel = 'web/test/purge-file.webp';
    mkdirSync(path.dirname(path.join(mediaDir, rel)), { recursive: true });
    writeFileSync(path.join(mediaDir, rel), 'x');
    db.prepare(
      `INSERT INTO photos (id, spot_id, file_web, file_thumb, exif, created_at)
       VALUES ('purgeph01', ?, 'test/purge-file.webp', 'test/purge-file.webp', '{}', ?)`,
    ).run(spot.id, new Date().toISOString());

    await app.request(`/api/spots/${spot.id}`, { method: 'DELETE' });
    const res = await app.request(`/api/spots/${spot.id}/purge`, { method: 'POST' });
    expect(res.status).toBe(204);
    expect(existsSync(path.join(mediaDir, rel))).toBe(false);

    const trash = (await (await app.request('/api/spots?deleted=1')).json()) as SpotDTO[];
    expect(trash.find((s) => s.id === spot.id)).toBeUndefined();

    const restoreAgain = await app.request(`/api/spots/${spot.id}/restore`, { method: 'POST' });
    expect(restoreAgain.status).toBe(404);
    const purgeAgain = await app.request(`/api/spots/${spot.id}/purge`, { method: 'POST' });
    expect(purgeAgain.status).toBe(404);
  });

  it('软删除后：照片列表可读，上传被拒（404）', async () => {
    const spot = await createSpot({ name: '软删照片联动' });
    const mediaDir = path.join(dataDir, 'media');
    const rel = 'web/test/softdel-file.webp';
    mkdirSync(path.dirname(path.join(mediaDir, rel)), { recursive: true });
    writeFileSync(path.join(mediaDir, rel), 'x');
    db.prepare(
      `INSERT INTO photos (id, spot_id, file_web, file_thumb, exif, created_at)
       VALUES ('softdel01', ?, 'test/softdel-file.webp', 'test/softdel-file.webp', '{}', ?)`,
    ).run(spot.id, new Date().toISOString());

    await app.request(`/api/spots/${spot.id}`, { method: 'DELETE' });
    const list = await app.request(`/api/spots/${spot.id}/photos`);
    expect(list.status).toBe(200);
    // 上传接口只接受未删除机位：无文件字段也应在机位检查处先 404
    const up = await app.request(`/api/spots/${spot.id}/photos`, {
      method: 'POST',
      body: new FormData(),
    });
    expect(up.status).toBe(404);
  });
});
