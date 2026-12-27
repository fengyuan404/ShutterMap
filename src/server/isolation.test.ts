import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { openDatabase } from './db';
import { createApiApp } from './app';
import type { ApiApp, TestClient } from './testHelpers';
import { registerUser } from './testHelpers';
import { createGeocoder } from './services/geocoder';
import type { PhotoDTO, SpotDTO } from '../shared/api';

let dataDir: string;
let app: ApiApp;
let db: ReturnType<typeof openDatabase>;
let alice: TestClient;
let bob: TestClient;

const asBlobPart = (data: Uint8Array): BlobPart => data as unknown as BlobPart;

async function jpegBuffer(): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width: 64, height: 48, channels: 3, background: { r: 100, g: 140, b: 200 } },
    })
      .jpeg()
      .toBuffer(),
  );
}

async function uploadPhoto(client: TestClient, spotId: string): Promise<PhotoDTO> {
  const form = new FormData();
  form.append('files[]', new File([asBlobPart(await jpegBuffer())], 'a.jpg'));
  const res = await client.request(`/api/spots/${spotId}/photos`, { method: 'POST', body: form });
  expect(res.status).toBe(201);
  return ((await res.json()) as PhotoDTO[])[0];
}

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-isolation-'));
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
  alice = await registerUser(app, db, { email: 'alice@example.com', username: 'alice' });
  bob = await registerUser(app, db, { email: 'bob@example.com', username: 'bob' });
});

afterAll(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('多用户数据隔离（Phase 1，ADR 0001）', () => {
  it('未登录：私有接口与媒体 401；公开端点仍 200', async () => {
    for (const url of [
      '/api/spots',
      '/api/export?format=amap',
      '/api/geocode?q=x',
      '/api/geocode/reverse?lat=30&lng=110',
      '/api/auth/me',
      '/api/me/export',
    ]) {
      expect((await app.request(url)).status).toBe(401);
    }
    expect((await app.request('/api/health')).status).toBe(200);
    expect((await app.request('/api/config')).status).toBe(200);
  });

  it('机位列表/详情/修改/删除/回收站操作全部按 owner 隔离', async () => {
    const created = await alice.json('/api/spots', {
      name: 'Alice 的机位',
      lat: 39.9,
      lng: 116.4,
    });
    expect(created.status).toBe(201);
    const aSpot = (await created.json()) as SpotDTO;

    const bCreated = await bob.json('/api/spots', { name: 'Bob 的机位', lat: 31.2, lng: 121.4 });
    const bSpot = (await bCreated.json()) as SpotDTO;

    const aList = (await (await alice.request('/api/spots')).json()) as SpotDTO[];
    expect(aList.map((s) => s.id)).toContain(aSpot.id);
    expect(aList.map((s) => s.id)).not.toContain(bSpot.id);

    const bList = (await (await bob.request('/api/spots')).json()) as SpotDTO[];
    expect(bList.map((s) => s.id)).toContain(bSpot.id);
    expect(bList.map((s) => s.id)).not.toContain(aSpot.id);

    // Bob 改/删 Alice 的机位 → 统一 404；Alice 数据不变
    expect((await bob.json(`/api/spots/${aSpot.id}`, { name: 'hacked' }, 'PATCH')).status).toBe(404);
    expect((await bob.request(`/api/spots/${aSpot.id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await bob.request(`/api/spots/${aSpot.id}/restore`, { method: 'POST' })).status).toBe(404);
    expect((await bob.request(`/api/spots/${aSpot.id}/purge`, { method: 'POST' })).status).toBe(404);

    const still = (await (await alice.request('/api/spots')).json()) as SpotDTO[];
    expect(still.find((s) => s.id === aSpot.id)?.name).toBe('Alice 的机位');

    // Alice 软删除后：Bob 的回收站不可见、不能恢复/彻底删除
    expect((await alice.request(`/api/spots/${aSpot.id}`, { method: 'DELETE' })).status).toBe(204);
    const aTrash = (await (await alice.request('/api/spots?deleted=1')).json()) as SpotDTO[];
    expect(aTrash.some((s) => s.id === aSpot.id)).toBe(true);
    const bTrash = (await (await bob.request('/api/spots?deleted=1')).json()) as SpotDTO[];
    expect(bTrash.some((s) => s.id === aSpot.id)).toBe(false);
    expect((await bob.request(`/api/spots/${aSpot.id}/restore`, { method: 'POST' })).status).toBe(404);
    expect((await bob.request(`/api/spots/${aSpot.id}/purge`, { method: 'POST' })).status).toBe(404);

    // Alice 自己可恢复
    expect((await alice.request(`/api/spots/${aSpot.id}/restore`, { method: 'POST' })).status).toBe(200);
  });

  it('照片与媒体 URL 按 owner 隔离：Bob 不可读/改/删/上传/访问 Alice 的图片', async () => {
    const spotRes = await alice.json('/api/spots', { name: 'Alice 照片机位', lat: 30, lng: 110 });
    const spot = (await spotRes.json()) as SpotDTO;
    const photo = await uploadPhoto(alice, spot.id);

    // Alice 可读媒体
    expect((await alice.request(`/api/media/${photo.id}/web`)).status).toBe(200);

    // Bob 访问 Alice 的媒体（三档）→ 404
    for (const variant of ['web', 'thumb', 'original']) {
      const res = await bob.request(`/api/media/${photo.id}/${variant}`);
      expect(res.status).toBe(404);
    }
    // Bob 访问 Alice 的照片列表/上传/修改/删除 → 404
    expect((await bob.request(`/api/spots/${spot.id}/photos`)).status).toBe(404);
    const form = new FormData();
    form.append('files[]', new File([asBlobPart(await jpegBuffer())], 'b.jpg'));
    expect((await bob.request(`/api/spots/${spot.id}/photos`, { method: 'POST', body: form })).status).toBe(404);
    expect((await bob.json(`/api/photos/${photo.id}`, { caption: 'hacked' }, 'PATCH')).status).toBe(404);
    expect((await bob.request(`/api/photos/${photo.id}`, { method: 'DELETE' })).status).toBe(404);

    // Alice 的照片与封面仍存在
    const photos = (await (await alice.request(`/api/spots/${spot.id}/photos`)).json()) as PhotoDTO[];
    expect(photos.map((p) => p.id)).toContain(photo.id);
    expect(photos.find((p) => p.id === photo.id)?.caption).toBe('');
  });

  it('导出隔离：只导出本人机位，他人 ids 无效', async () => {
    const aRes = await alice.request('/api/export?format=amap');
    expect(aRes.status).toBe(200);
    const aText = Buffer.from(await aRes.arrayBuffer()).toString('latin1');
    expect(aText.length).toBeGreaterThan(0);

    // 创建明确的 Bob 专属机位并验证 Bob 导出可用、ids 指向 Alice 机位 → 400
    const bSpot = (await (
      await bob.json('/api/spots', { name: 'Bob 专属导出', lat: 22, lng: 114 })
    ).json()) as SpotDTO;
    const bRes = await bob.request(`/api/export?format=amap&ids=${bSpot.id}`);
    expect(bRes.status).toBe(200);
    // Bob 的导出里找不到 Alice 的机位名
    const bZip = Buffer.from(await bRes.arrayBuffer());
    expect(bZip.includes(Buffer.from('Alice 的机位'))).toBe(false);

    const aSpot = (await (
      await alice.json('/api/spots', { name: 'Alice 专属导出', lat: 23, lng: 113 })
    ).json()) as SpotDTO;
    expect((await bob.request(`/api/export?format=amap&ids=${aSpot.id}`)).status).toBe(400);
  });

  it('备份导出隔离：Bob 导出 ZIP 不含 Alice 的机位；/api/backups 已移除（404）', async () => {
    const res = await bob.request('/api/me/export');
    expect(res.status).toBe(200);
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.includes(Buffer.from('Alice 的机位'))).toBe(false);
    expect((await bob.request('/api/backups')).status).toBe(404);
    expect((await bob.request('/api/backups', { method: 'POST' })).status).toBe(404);
  });
});
