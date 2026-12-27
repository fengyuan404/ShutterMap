import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from './db';
import { createApiApp } from './app';
import type { ApiApp, TestClient } from './testHelpers';
import { registerUser } from './testHelpers';
import { createGeocoder } from './services/geocoder';
import type { SpotDTO } from '../shared/api';
import type { HealthResponse } from '../shared/api';
import { EXPLORE_TAG } from '../shared/types';

let dataDir: string;
let app: ApiApp;
let client: TestClient;
let db: ReturnType<typeof openDatabase>;

beforeAll(async () => {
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
  client = await registerUser(app, db);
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
  const res = await client.request('/api/spots', json(body));
  expect(res.status).toBe(201);
  return (await res.json()) as SpotDTO;
}

describe('GET /api/health（契约 §6.1）', () => {
  it('返回 ok/version（公开，不再暴露全局 spotCount）', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as HealthResponse & { spotCount?: unknown };
    expect(body.ok).toBe(true);
    expect(body.version).toBe('test');
    expect(body.spotCount).toBeUndefined();
  });

  it('未登录访问私有接口 → 401', async () => {
    const res = await app.request('/api/spots');
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: string };
    expect(typeof body.error).toBe('string');
  });
});

describe('POST /api/spots', () => {
  it('正例：201，返回 SpotDTO 结构', async () => {
    const spot = await createSpot({
      name: '国贸桥东南角天桥',
      directionsDeg: [265],
      focalMin: 70,
      focalMax: 200,
      tags: ['城市', '日落'],
      notes: '蓝调时刻车流最佳',
    });
    expect(spot.id).toHaveLength(8);
    expect(spot).toMatchObject({
      name: '国贸桥东南角天桥',
      directionsDeg: [265],
      focalMin: 70,
      focalMax: 200,
      tags: ['城市', '日落'],
      coverPhotoId: null,
      coverThumbUrl: null,
      photoCount: 0,
    });
    expect(new Date(spot.createdAt).toISOString()).toBe(spot.createdAt);
  });

  it('多方位：多值 + 服务端归一化（去重、顺序保持）', async () => {
    const spot = await createSpot({ name: '东西双向', directionsDeg: [90, 90, 265] });
    expect(spot.directionsDeg).toEqual([90, 265]);
  });

  it('directionsDeg 缺省 → 空数组（未记录）', async () => {
    const spot = await createSpot({ name: '未记朝向' });
    expect(spot.directionsDeg).toEqual([]);
  });

  it('fovLengthM：正例落库；缺省 null（=默认 500m）', async () => {
    const withLen = await createSpot({ name: '锥长机位', fovLengthM: 800 });
    expect(withLen.fovLengthM).toBe(800);
    const noLen = await createSpot({ name: '无锥长机位' });
    expect(noLen.fovLengthM).toBeNull();
  });

  it('反例：fovLengthM 越界 → 400', async () => {
    const small = await client.request('/api/spots', json({ lat: 1, lng: 1, fovLengthM: 5 }));
    expect(small.status).toBe(400);
    const big = await client.request('/api/spots', json({ lat: 1, lng: 1, fovLengthM: 20_000 }));
    expect(big.status).toBe(400);
  });

  it('visitStatus（队列③）：缺省 unvisited；显式值落库；非法值 → 400', async () => {
    const d = await createSpot({ name: 'default status' });
    expect(d.visitStatus).toBe('unvisited');
    const s = await createSpot({ name: 'shot spot', visitStatus: 'shot' });
    expect(s.visitStatus).toBe('shot');
    const bad = await client.request('/api/spots', json({ lat: 1, lng: 1, visitStatus: 'gone' }));
    expect(bad.status).toBe(400);
  });

  it('kind（区域标记 §7.16）：缺省 spot；显式 area 落库；非法值 → 400', async () => {
    const d = await createSpot({ name: '默认类型' });
    expect(d.kind).toBe('spot');
    const a = await createSpot({ name: '贡嘎山 · 西坡', kind: 'area' });
    expect(a.kind).toBe('area');
    const bad = await client.request('/api/spots', json({ lat: 1, lng: 1, kind: 'park' }));
    expect(bad.status).toBe(400);
  });

  it('isExplore（探索机位 §7.17）：缺省 false；显式 true 且强制未去；区域强制 false', async () => {
    const normal = await createSpot({ name: '正式机位' });
    expect(normal.isExplore).toBe(false);

    // 显式 shot + 探索：服务端强制回落 unvisited（探索态只能未去）
    const explore = await createSpot({
      name: '待确认点位',
      isExplore: true,
      visitStatus: 'shot',
    });
    expect(explore.isExplore).toBe(true);
    expect(explore.visitStatus).toBe('unvisited');

    // 范围拍板：仅机位可勾，区域即使传 true 也落 false
    const area = await createSpot({ name: '探索区域', kind: 'area', isExplore: true });
    expect(area.isExplore).toBe(false);
  });

  it('name 缺省 → 空串（展示为未命名机位）', async () => {
    const spot = await createSpot({ name: undefined });
    expect(spot.name).toBe('');
  });

  it('反例：纬度越界 → 400 { error }', async () => {
    const res = await client.request('/api/spots', json({ lat: 123, lng: 116 }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(typeof body.error).toBe('string');
  });

  it('反例：朝向数组越界值 / 超 8 个 → 400', async () => {
    const over = await client.request('/api/spots', json({ lat: 1, lng: 1, directionsDeg: [360] }));
    expect(over.status).toBe(400);
    const nine = await client.request(
      '/api/spots',
      json({ lat: 1, lng: 1, directionsDeg: [0, 45, 90, 135, 180, 225, 270, 315, 33] }),
    );
    expect(nine.status).toBe(400);
  });

  it('反例：非 JSON body → 400', async () => {
    const res = await client.request('/api/spots', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'not-json',
    });
    expect(res.status).toBe(400);
  });
});

describe('GET /api/spots', () => {
  it('返回列表且筛选参数生效（dirSectors 环形 + 多方位任一命中）', async () => {
    const before = (await (await client.request('/api/spots')).json()) as SpotDTO[];
    const west = await createSpot({ name: '环形西侧', directionsDeg: [350] });
    await createSpot({ name: '环形东侧', directionsDeg: [90] });
    const dual = await createSpot({ name: '东西双向', directionsDeg: [90, 265] });

    const all = (await (await client.request('/api/spots')).json()) as SpotDTO[];
    expect(all.length).toBe(before.length + 3);

    // 350° 落在 N 扇区（337.5–22.5）
    const north = (await (await client.request('/api/spots?dirSectors=N')).json()) as SpotDTO[];
    expect(north.some((s) => s.id === west.id)).toBe(true);
    expect(north.some((s) => s.name === '环形东侧')).toBe(false);

    // 多方位：东西双向对 W 筛选任一方位命中
    const westOnly = (await (await client.request('/api/spots?dirSectors=W')).json()) as SpotDTO[];
    expect(westOnly.some((s) => s.id === dual.id)).toBe(true);
    expect(westOnly.some((s) => s.name === '环形东侧')).toBe(false);

    const filtered = (await (await client.request('/api/spots?q=环形东侧')).json()) as SpotDTO[];
    expect(filtered).toHaveLength(1);
    expect(filtered[0].name).toBe('环形东侧');
  });

  it('?kinds= 服务端筛选（区域标记 §7.16，OR 语义）', async () => {
    const area = await createSpot({ name: '亚丁 · 洛绒牛场', kind: 'area', lat: 29.1, lng: 100.3 });
    await createSpot({ name: '普通机位甲', lat: 29.2, lng: 100.4 });

    const onlyArea = (await (await client.request('/api/spots?kinds=area')).json()) as SpotDTO[];
    expect(onlyArea.some((s) => s.id === area.id)).toBe(true);
    expect(onlyArea.every((s) => s.kind === 'area')).toBe(true);

    // 双全选 = 不筛（列表至少含 area + spot 各一）
    const both = (await (await client.request('/api/spots?kinds=spot,area')).json()) as SpotDTO[];
    expect(both.some((s) => s.kind === 'area')).toBe(true);
    expect(both.some((s) => s.kind === 'spot')).toBe(true);

    // 与 visitStatuses AND：区域 + 已出片
    const areaShot = (await createSpot({
      name: '已出片的区域',
      kind: 'area',
      visitStatus: 'shot',
      lat: 29.3,
      lng: 100.5,
    })) as SpotDTO;
    const combo = (await (await client.request('/api/spots?kinds=area&visitStatuses=shot')).json()) as SpotDTO[];
    expect(combo.some((s) => s.id === areaShot.id)).toBe(true);
    expect(combo.every((s) => s.kind === 'area' && s.visitStatus === 'shot')).toBe(true);
    // 普通已出片机位不因状态命中而进入区域筛选
    const shotSpot = await createSpot({ name: '已出片机位', visitStatus: 'shot', lat: 29.4, lng: 100.6 });
    expect(combo.some((s) => s.id === shotSpot.id)).toBe(false);
  });

  it('?focalMin=&focalMax=&focalMaxTolerance= 服务端筛选（§7.3：只放宽最长端）', async () => {
    const wideShort = await createSpot({ name: '焦段24-26', focalMin: 24, focalMax: 26, lat: 31.1, lng: 102.1 });
    const normal = await createSpot({ name: '焦段24-70', focalMin: 24, focalMax: 70, lat: 31.2, lng: 102.2 });
    const superzoom = await createSpot({ name: '焦段28-200', focalMin: 28, focalMax: 200, lat: 31.3, lng: 102.3 });
    const longer = await createSpot({ name: '焦段76-200', focalMin: 76, focalMax: 200, lat: 31.4, lng: 102.4 });
    const tooLong = await createSpot({ name: '焦段83-200', focalMin: 83, focalMax: 200, lat: 31.5, lng: 102.5 });

    const base = (await (await client.request('/api/spots?focalMin=28&focalMax=75')).json()) as SpotDTO[];
    const ids = new Set(base.map((s) => s.id));
    expect(ids.has(normal.id)).toBe(true);
    expect(ids.has(superzoom.id)).toBe(true);
    expect(ids.has(wideShort.id)).toBe(false);
    expect(ids.has(longer.id)).toBe(false);
    expect(ids.has(tooLong.id)).toBe(false);

    // +10%：查询上限 82.5，76-200 进入命中；83-200 仍不命中（最广端 83 > 82.5）
    const tol = (await (
      await client.request('/api/spots?focalMin=28&focalMax=75&focalMaxTolerance=0.1')
    ).json()) as SpotDTO[];
    const tolIds = new Set(tol.map((s) => s.id));
    expect(tolIds.has(normal.id)).toBe(true);
    expect(tolIds.has(longer.id)).toBe(true);
    expect(tolIds.has(tooLong.id)).toBe(false);
    expect(tolIds.has(wideShort.id)).toBe(false);

    // 反向录入按同一范围处理
    const reversed = (await (
      await client.request('/api/spots?focalMin=75&focalMax=28')
    ).json()) as SpotDTO[];
    expect(reversed.some((s) => s.id === normal.id)).toBe(true);

    // 定焦目标（focalMin=focalMax=50）：查询 [50,50]；变焦 24-70 能覆盖 50 也命中
    // （这是“目标为定焦”，不是“只筛定焦机位”）
    const primeTarget = (await (
      await client.request('/api/spots?focalMin=50&focalMax=50')
    ).json()) as SpotDTO[];
    const primeIds = new Set(primeTarget.map((s) => s.id));
    expect(primeIds.has(normal.id)).toBe(true);
    expect(primeIds.has(superzoom.id)).toBe(true);
    expect(primeIds.has(longer.id)).toBe(false);
    expect(primeIds.has(tooLong.id)).toBe(false);
  });

  it('?explore= 与 ?kinds= 服务端筛选：机位/探索同层 OR（机位不含探索）', async () => {
    const explore = await createSpot({ name: '探索筛选目标', isExplore: true, lat: 30.1, lng: 101.1 });
    const normal = await createSpot({ name: '探索筛选对照', lat: 30.2, lng: 101.2 });

    const onlyExplore = (await (await client.request('/api/spots?explore=1')).json()) as SpotDTO[];
    expect(onlyExplore.every((s) => s.isExplore)).toBe(true);
    expect(onlyExplore.some((s) => s.id === explore.id)).toBe(true);
    expect(onlyExplore.some((s) => s.id === normal.id)).toBe(false);

    // 机位 = 正式机位：不含探索（用户反馈修正的关键语义）
    const onlySpot = (await (await client.request('/api/spots?kinds=spot')).json()) as SpotDTO[];
    expect(onlySpot.some((s) => s.id === normal.id)).toBe(true);
    expect(onlySpot.some((s) => s.id === explore.id)).toBe(false);

    // 机位 + 探索 = 并集：两者都在，且加选探索不会减少正式机位
    const union = (await (await client.request('/api/spots?kinds=spot&explore=1')).json()) as SpotDTO[];
    expect(union.some((s) => s.id === normal.id)).toBe(true);
    expect(union.some((s) => s.id === explore.id)).toBe(true);
    expect(union.every((s) => s.kind === 'spot')).toBe(true);

    // 与其他条件 AND：探索 + 关键词命中
    const combo = (await (
      await client.request('/api/spots?explore=1&q=' + encodeURIComponent('筛选目标'))
    ).json()) as SpotDTO[];
    expect(combo.some((s) => s.id === explore.id)).toBe(true);
    expect(combo.every((s) => s.isExplore)).toBe(true);
  });
});

describe('PATCH /api/spots/:id', () => {
  it('正例：部分字段更新（含多方位改写）', async () => {
    const spot = await createSpot();
    const res = await client.request(`/api/spots/${spot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ directionsDeg: [10, 200], tags: ['日出'] }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(200);
    const updated = (await res.json()) as SpotDTO;
    expect(updated).toMatchObject({ directionsDeg: [10, 200], tags: ['日出'], name: '测试机位' });
    expect(updated.updatedAt >= spot.updatedAt).toBe(true);

    // 清空朝向 = 空数组
    const clear = await client.request(`/api/spots/${spot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ directionsDeg: [] }),
      headers: { 'content-type': 'application/json' },
    });
    expect(clear.status).toBe(200);
    expect(((await clear.json()) as SpotDTO).directionsDeg).toEqual([]);
  });

  it('fovLengthM：改写与置 null（重置默认）', async () => {
    const spot = await createSpot({ name: '锥长Patch' });
    const set = await client.request(`/api/spots/${spot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ fovLengthM: 1200 }),
      headers: { 'content-type': 'application/json' },
    });
    expect(((await set.json()) as SpotDTO).fovLengthM).toBe(1200);
    const reset = await client.request(`/api/spots/${spot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ fovLengthM: null }),
      headers: { 'content-type': 'application/json' },
    });
    expect(((await reset.json()) as SpotDTO).fovLengthM).toBeNull();
  });

  it('kind（区域标记 §7.16）：PATCH 区域↔机位互转（朝向等字段保留不丢）', async () => {
    const spot = await createSpot({ name: '互转测试', directionsDeg: [180], focalMin: 24, focalMax: 70 });
    const toArea = await client.request(`/api/spots/${spot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ kind: 'area' }),
      headers: { 'content-type': 'application/json' },
    });
    expect(toArea.status).toBe(200);
    const asArea = (await toArea.json()) as SpotDTO;
    expect(asArea.kind).toBe('area');
    // 数据保留仅不再展示：转回机位朝向/焦段还在
    expect(asArea.directionsDeg).toEqual([180]);
    expect(asArea.focalMin).toBe(24);

    const back = await client.request(`/api/spots/${spot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ kind: 'spot' }),
      headers: { 'content-type': 'application/json' },
    });
    expect(((await back.json()) as SpotDTO).kind).toBe('spot');

    const bad = await client.request(`/api/spots/${spot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ kind: 'zone' }),
      headers: { 'content-type': 'application/json' },
    });
    expect(bad.status).toBe(400);
  });

  it('visitStatus：改写 + ?visitStatuses= 服务端筛选（多选 OR）', async () => {
    const kept = await createSpot({ name: 'status shot', visitStatus: 'shot' });
    const spot = await createSpot({ name: 'status patch' });
    const res = await client.request(`/api/spots/${spot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ visitStatus: 'visited' }),
      headers: { 'content-type': 'application/json' },
    });
    expect(((await res.json()) as SpotDTO).visitStatus).toBe('visited');

    const shots = (await (await client.request('/api/spots?visitStatuses=shot')).json()) as SpotDTO[];
    expect(shots.every((s) => s.visitStatus === 'shot')).toBe(true);
    expect(shots.some((s) => s.id === kept.id)).toBe(true);
    expect(shots.some((s) => s.id === spot.id)).toBe(false);

    // 多选：visited,shot 两种状态都命中
    const both = (await (await client.request('/api/spots?visitStatuses=visited,shot')).json()) as SpotDTO[];
    expect(both.some((s) => s.id === kept.id)).toBe(true);
    expect(both.some((s) => s.id === spot.id)).toBe(true);
    expect(both.every((s) => s.visitStatus === 'visited' || s.visitStatus === 'shot')).toBe(true);
  });

  it('isExplore（探索机位 §7.17）：勾选强制未去；转正自动补「探索转入」且去重；满 20 标签跳过', async () => {
    const spot = await createSpot({ name: '探索流转', visitStatus: 'shot' });
    const patch = (body: unknown) =>
      client.request(`/api/spots/${spot.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      });

    // 正式 → 探索：即使显式传 shot 也强制未去（服务端兜底）
    const asExplore = (await (await patch({ isExplore: true, visitStatus: 'shot' })).json()) as SpotDTO;
    expect(asExplore.isExplore).toBe(true);
    expect(asExplore.visitStatus).toBe('unvisited');

    // 探索 → 正式：自动补标签
    const back = (await (await patch({ isExplore: false })).json()) as SpotDTO;
    expect(back.isExplore).toBe(false);
    expect(back.tags).toContain(EXPLORE_TAG);

    // 重复转正不重复加标签
    const again = (await (await patch({ isExplore: false })).json()) as SpotDTO;
    expect(again.tags.filter((t) => t === EXPLORE_TAG)).toHaveLength(1);

    // 标签满 20：跳过自动标签，不挤掉用户标签
    const full = await createSpot({
      name: '标签满的探索点',
      isExplore: true,
      tags: Array.from({ length: 20 }, (_, i) => `t${i}`),
    });
    const fullBack = (await (
      await client.request(`/api/spots/${full.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isExplore: false }),
        headers: { 'content-type': 'application/json' },
      })
    ).json()) as SpotDTO;
    expect(fullBack.tags).toHaveLength(20);
    expect(fullBack.tags).not.toContain(EXPLORE_TAG);
  });

  it('isExplore：探索点转区域自动清除探索标记（区域不支持探索，也不加转正标签）', async () => {
    const spot = await createSpot({ name: '探索转区域', isExplore: true });
    const res = await client.request(`/api/spots/${spot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ kind: 'area' }),
      headers: { 'content-type': 'application/json' },
    });
    const area = (await res.json()) as SpotDTO;
    expect(area.kind).toBe('area');
    expect(area.isExplore).toBe(false);
    expect(area.tags).not.toContain(EXPLORE_TAG);
  });

  it('反例：朝向越界 → 400', async () => {
    const spot = await createSpot();
    const res = await client.request(`/api/spots/${spot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ directionsDeg: [360] }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(400);
  });

  it('反例：不存在 → 404', async () => {
    const res = await client.request('/api/spots/nope0000', {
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
    const del = await client.request(`/api/spots/${spot.id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    const all = (await (await client.request('/api/spots')).json()) as SpotDTO[];
    expect(all.find((s) => s.id === spot.id)).toBeUndefined();

    const again = await client.request(`/api/spots/${spot.id}`, { method: 'DELETE' });
    expect(again.status).toBe(404);
  });
});

describe('未知接口', () => {
  it('/api/xxx → 404 { error }', async () => {
    const res = await client.request('/api/xxx');
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string };
    expect(typeof body.error).toBe('string');
  });
});

describe('回收站（软删除，契约 §6.1 V2-2）', () => {
  it('DELETE 后默认列表不可见、?deleted=1 可见（含 deletedAt）、restore 回归', async () => {
    const spot = await createSpot({ name: '回收站测试' });
    const del = await client.request(`/api/spots/${spot.id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);

    const active = (await (await client.request('/api/spots')).json()) as SpotDTO[];
    expect(active.find((s) => s.id === spot.id)).toBeUndefined();

    const trash = (await (await client.request('/api/spots?deleted=1')).json()) as SpotDTO[];
    const trashed = trash.find((s) => s.id === spot.id);
    expect(trashed).toBeDefined();
    expect(trashed!.deletedAt).toBeTruthy();

    const res = await client.request(`/api/spots/${spot.id}/restore`, { method: 'POST' });
    expect(res.status).toBe(200);
    const restored = (await res.json()) as SpotDTO;
    expect(restored.deletedAt).toBeNull();
    const active2 = (await (await client.request('/api/spots')).json()) as SpotDTO[];
    expect(active2.find((s) => s.id === spot.id)).toBeDefined();
  });

  it('restore 反例：不在回收站 → 404', async () => {
    const spot = await createSpot({ name: '未删除机位' });
    const res = await client.request(`/api/spots/${spot.id}/restore`, { method: 'POST' });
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

    await client.request(`/api/spots/${spot.id}`, { method: 'DELETE' });
    const res = await client.request(`/api/spots/${spot.id}/purge`, { method: 'POST' });
    expect(res.status).toBe(204);
    expect(existsSync(path.join(mediaDir, rel))).toBe(false);

    const trash = (await (await client.request('/api/spots?deleted=1')).json()) as SpotDTO[];
    expect(trash.find((s) => s.id === spot.id)).toBeUndefined();

    const restoreAgain = await client.request(`/api/spots/${spot.id}/restore`, { method: 'POST' });
    expect(restoreAgain.status).toBe(404);
    const purgeAgain = await client.request(`/api/spots/${spot.id}/purge`, { method: 'POST' });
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

    await client.request(`/api/spots/${spot.id}`, { method: 'DELETE' });
    const list = await client.request(`/api/spots/${spot.id}/photos`);
    expect(list.status).toBe(200);
    // 上传接口只接受未删除机位：无文件字段也应在机位检查处先 404
    const up = await client.request(`/api/spots/${spot.id}/photos`, {
      method: 'POST',
      body: new FormData(),
    });
    expect(up.status).toBe(404);
  });
});

describe('多方位 DB 迁移（队列①）', () => {
  it('老库单值 direction_deg 升级后迁移为数组唯一元素', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'shuttermap-mig-'));
    let legacy: Database.Database | null = null;
    try {
      // 手工造一个不含 directions_deg/deleted_at 的老 schema 库
      legacy = new Database(path.join(dir, 'shuttermap.db'));
      legacy.exec(`
        CREATE TABLE spots (
          id            TEXT PRIMARY KEY,
          name          TEXT NOT NULL,
          lat           REAL NOT NULL,
          lng           REAL NOT NULL,
          direction_deg INTEGER,
          focal_min     INTEGER,
          focal_max     INTEGER,
          tags          TEXT NOT NULL DEFAULT '[]',
          notes         TEXT NOT NULL DEFAULT '',
          cover_photo_id TEXT,
          created_at    TEXT NOT NULL,
          updated_at    TEXT NOT NULL
        );
      `);
      legacy
        .prepare(
          `INSERT INTO spots (id, name, lat, lng, direction_deg, focal_min, focal_max, tags, notes, created_at, updated_at)
           VALUES ('legacy01', '老机位', 39.9, 116.4, 258, 70, 200, '[]', '', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        )
        .run();
      legacy.prepare(
        `INSERT INTO spots (id, name, lat, lng, direction_deg, tags, notes, created_at, updated_at)
         VALUES ('legacy02', '无朝向老机位', 39.8, 116.3, NULL, '[]', '', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      ).run();
      legacy.close();
      legacy = null;

      // openDatabase 触发迁移：加列 + 幂等回填
      const migrated = openDatabase(dir);
      const rows = migrated
        .prepare('SELECT id, directions_deg, kind, is_explore FROM spots ORDER BY id')
        .all() as Array<{ id: string; directions_deg: string; kind: string; is_explore: number }>;
      expect(JSON.parse(rows.find((r) => r.id === 'legacy01')!.directions_deg)).toEqual([258]);
      expect(JSON.parse(rows.find((r) => r.id === 'legacy02')!.directions_deg)).toEqual([]);
      // 区域标记（§7.16）：老库无 kind 列 → ALTER 带默认值，存量行全部保持机位语义
      expect(rows.every((r) => r.kind === 'spot')).toBe(true);
      // 探索机位（§7.17）：老库无 is_explore 列 → ALTER 默认 0，存量行全部为正式机位
      expect(rows.every((r) => r.is_explore === 0)).toBe(true);
      migrated.close();
    } finally {
      legacy?.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});
