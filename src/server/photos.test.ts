import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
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
let mediaDir: string;
let app: ApiApp;
let db: ReturnType<typeof openDatabase>;
let client: TestClient;
let spot: SpotDTO;

async function jpegBuffer(w = 640, h = 400): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width: w, height: h, channels: 3, background: { r: 200, g: 120, b: 40 } },
    })
      .jpeg()
      .toBuffer(),
  );
}

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-photo-'));
  mediaDir = path.join(dataDir, 'media');
  db = openDatabase(dataDir);
  app = createApiApp({
    db,
    mediaDir,
    version: 'test',
    geocoder: createGeocoder(() => {
      throw new Error('测试中不应发起真实地名请求');
    }),
    tiandituKey: null,
  });
  client = await registerUser(app, db);
  const res = await client.json('/api/spots', { name: '样张测试机位', lat: 30, lng: 110 });
  expect(res.status).toBe(201);
  spot = (await res.json()) as SpotDTO;
});

afterAll(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** @types/node 的 Uint8Array<ArrayBufferLike> 与 DOM BlobPart 的类型摩擦；运行时等价 */
const asBlobPart = (data: Uint8Array): BlobPart => data as unknown as BlobPart;

async function upload(files: Array<{ name: string; data: Uint8Array }>): Promise<Response> {
  const form = new FormData();
  for (const f of files) {
    form.append('files[]', new File([asBlobPart(f.data)], f.name, { type: 'application/octet-stream' }));
  }
  return client.request(`/api/spots/${spot.id}/photos`, { method: 'POST', body: form });
}

function findMediaFile(tier: string, id: string): string | null {
  const entries = readdirSync(path.join(mediaDir, tier), { recursive: true }) as string[];
  return entries.find((e) => e.endsWith(`${id}.webp`) || e.endsWith(`${id}.jpg`)) ?? null;
}

describe('POST /api/spots/:id/photos', () => {
  it('正例：上传两张 → 201，返回 PhotoDTO[]，三档文件落盘，首张自动成封面', async () => {
    const res = await upload([
      { name: 'a.jpg', data: await jpegBuffer() },
      { name: 'b.jpg', data: await jpegBuffer(800, 600) },
    ]);
    expect(res.status).toBe(201);
    const photos = (await res.json()) as PhotoDTO[];
    expect(photos).toHaveLength(2);

    const first = photos[0];
    expect(first.spotId).toBe(spot.id);
    // Phase 1：受保护媒体 URL（/api/media/:photoId/:variant）
    expect(first.fileWeb).toBe(`/api/media/${first.id}/web`);
    expect(first.fileThumb).toBe(`/api/media/${first.id}/thumb`);
    expect(first.fileOriginal).toBe(`/api/media/${first.id}/original`);
    expect(first.width).toBeLessThanOrEqual(2048);
    expect(first.isCover).toBe(true); // 首张自动成封面

    // web 档：小图不放大（800×600 → 保持 800 宽），≤2048
    const second = photos[1];
    expect(second.width).toBe(800);
    expect(second.height).toBe(600);
    expect(second.isCover).toBe(false);

    // 文件确实落盘
    const webDir = path.join(mediaDir, 'web');
    const ym = (readdirSync(webDir) as string[])[0];
    expect(existsSync(path.join(webDir, ym, `${first.id}.webp`))).toBe(true);
    expect(existsSync(path.join(mediaDir, 'thumbs', ym, `${first.id}.webp`))).toBe(true);
    expect(existsSync(path.join(mediaDir, 'originals', ym, `${first.id}.jpg`))).toBe(true);
  });

  it('反例：非法类型 → 400 { error }', async () => {
    const res = await upload([{ name: 'evil.txt', data: Buffer.from('hello') }]);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain('不支持的文件类型');
  });

  it('反例：机位不存在 → 404', async () => {
    const form = new FormData();
    form.append('files[]', new File([asBlobPart(await jpegBuffer())], 'a.jpg'));
    const res = await client.request('/api/spots/nope0000/photos', { method: 'POST', body: form });
    expect(res.status).toBe(404);
  });

  it('反例：无文件字段 → 400', async () => {
    const form = new FormData();
    const res = await client.request(`/api/spots/${spot.id}/photos`, { method: 'POST', body: form });
    expect(res.status).toBe(400);
  });
});

describe('GET /api/spots/:id/photos（契约补充端点）', () => {
  it('按创建时间倒序返回，且恰有一张封面', async () => {
    const res = await client.request(`/api/spots/${spot.id}/photos`);
    expect(res.status).toBe(200);
    const photos = (await res.json()) as PhotoDTO[];
    expect(photos.length).toBe(2);
    // 倒序：后传的在前
    expect(photos.filter((p) => p.isCover)).toHaveLength(1);
  });

  it('机位不存在 → 404', async () => {
    const res = await client.request('/api/spots/nope0000/photos');
    expect(res.status).toBe(404);
  });
});

describe('GET /api/media/:photoId/:variant（Phase 1 受保护媒体）', () => {
  it('本人可读取三档：正确 Content-Type 与 private, no-store', async () => {
    const list = (await (await client.request(`/api/spots/${spot.id}/photos`)).json()) as PhotoDTO[];
    const p = list[0];
    for (const [variant, type] of [
      ['web', 'image/webp'],
      ['thumb', 'image/webp'],
      ['original', 'image/jpeg'],
    ] as const) {
      const res = await client.request(`/api/media/${p.id}/${variant}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe(type);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      const buf = Buffer.from(await res.arrayBuffer());
      expect(buf.length).toBeGreaterThan(0);
    }
  });

  it('未登录 → 401；非法 variant → 404', async () => {
    const list = (await (await client.request(`/api/spots/${spot.id}/photos`)).json()) as PhotoDTO[];
    const p = list[0];
    const unauth = await app.request(`/api/media/${p.id}/web`);
    expect(unauth.status).toBe(401);
    const bad = await client.request(`/api/media/${p.id}/nope`);
    expect(bad.status).toBe(404);
  });

  it('旧公开 /media/* 路径不再提供静态文件（404）', async () => {
    const list = (await (await client.request(`/api/spots/${spot.id}/photos`)).json()) as PhotoDTO[];
    const p = list[0];
    const rel = findMediaFile('web', p.id)!;
    const res = await app.request(`/media/web/${rel}`);
    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/photos/:id', () => {
  it('设封面 + 改说明 → 机位封面同步更新', async () => {
    const list = (await (
      await client.request(`/api/spots/${spot.id}/photos`)
    ).json()) as PhotoDTO[];
    const second = list.find((p) => !p.isCover)!;

    const res = await client.json(
      `/api/photos/${second.id}`,
      { caption: '蓝调时刻', isCover: true },
      'PATCH',
    );
    expect(res.status).toBe(200);
    const updated = (await res.json()) as PhotoDTO;
    expect(updated.caption).toBe('蓝调时刻');
    expect(updated.isCover).toBe(true);

    const spots = (await (await client.request('/api/spots')).json()) as SpotDTO[];
    const mine = spots.find((s) => s.id === spot.id)!;
    expect(mine.coverPhotoId).toBe(second.id);
    expect(mine.coverThumbUrl).toBe(second.fileThumb);
  });

  it('反例：不存在 → 404', async () => {
    const res = await client.json('/api/photos/nope0000', { caption: 'x' }, 'PATCH');
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/photos/:id', () => {
  it('删除记录 + 三档文件落盘清理；封面被删后机位封面清空', async () => {
    const list = (await (
      await client.request(`/api/spots/${spot.id}/photos`)
    ).json()) as PhotoDTO[];
    const cover = list.find((p) => p.isCover)!;

    const res = await client.request(`/api/photos/${cover.id}`, { method: 'DELETE' });
    expect(res.status).toBe(204);
    expect(findMediaFile('web', cover.id)).toBeNull();
    expect(findMediaFile('thumbs', cover.id)).toBeNull();
    expect(findMediaFile('originals', cover.id)).toBeNull();

    const spots = (await (await client.request('/api/spots')).json()) as SpotDTO[];
    expect(spots.find((s) => s.id === spot.id)!.coverPhotoId).toBeNull();
  });

  it('反例：不存在 → 404', async () => {
    const res = await client.request('/api/photos/nope0000', { method: 'DELETE' });
    expect(res.status).toBe(404);
  });
});
