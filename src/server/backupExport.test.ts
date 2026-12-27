import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { openDatabase } from './db';
import { createApiApp } from './app';
import type { ApiApp, TestClient } from './testHelpers';
import { registerUser } from './testHelpers';
import { createGeocoder } from './services/geocoder';
import { readZip } from './services/zip';
import type { BackupManifest } from '../shared/backup';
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
      create: { width: 120, height: 80, channels: 3, background: { r: 180, g: 100, b: 60 } },
    })
      .jpeg({ quality: 90 })
      .toBuffer(),
  );
}

async function upload(client: TestClient, spotId: string, data: Uint8Array): Promise<PhotoDTO> {
  const form = new FormData();
  form.append('files[]', new File([asBlobPart(data)], 'original.jpg'));
  const res = await client.request(`/api/spots/${spotId}/photos`, { method: 'POST', body: form });
  expect(res.status).toBe(201);
  return ((await res.json()) as PhotoDTO[])[0];
}

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-backup-export-'));
  db = openDatabase(dataDir);
  app = createApiApp({
    db,
    mediaDir: path.join(dataDir, 'media'),
    version: '0.2.0-test',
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

describe('GET /api/me/export（本地备份 ZIP，Phase 1）', () => {
  it('未登录 → 401', async () => {
    expect((await app.request('/api/me/export')).status).toBe(401);
  });

  it('导出 ZIP：manifest/spots/geojson/原图原始字节（不二次压缩）/web 图；只含本人未删除机位', async () => {
    const spot = (await (
      await alice.json('/api/spots', {
        name: '备份机位',
        lat: 39.9087,
        lng: 116.4612,
        directionsDeg: [265],
        focalMin: 70,
        focalMax: 200,
        tags: ['城市'],
        notes: '蓝调',
        visitStatus: 'visited',
      })
    ).json()) as SpotDTO;
    const originalBytes = await jpegBuffer();
    const photo = await upload(alice, spot.id, originalBytes);

    // Bob 的机位不应出现在 Alice 的备份中
    await bob.json('/api/spots', { name: 'Bob 私有', lat: 22, lng: 114 });

    const res = await alice.request('/api/me/export');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-disposition')).toMatch(
      /^attachment; filename="shuttermap-backup-\d{8}-\d{4}\.zip"$/,
    );

    const buf = Buffer.from(await res.arrayBuffer());
    const entries = readZip(buf);
    const byName = new Map(entries.map((e) => [e.name, e.data]));

    const manifest = JSON.parse(byName.get('manifest.json')!.toString('utf8')) as BackupManifest;
    expect(manifest.format).toBe('shuttermap-backup');
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.appVersion).toBe('0.2.0-test');
    expect(manifest.counts).toMatchObject({ spots: 1, photos: 1, originals: 1, warnings: 0 });
    expect(manifest.warnings).toEqual([]);
    expect(manifest.photos).toHaveLength(1);
    expect(manifest.photos[0].id).toBe(photo.id);
    expect(manifest.photos[0].originalZipPath).toMatch(/^media\/originals\//);
    expect(manifest.photos[0].webZipPath).toMatch(/^media\/web\//);

    // spots.json：完整元数据（含经纬度）
    const spotsJson = JSON.parse(byName.get('spots.json')!.toString('utf8')) as {
      spots: SpotDTO[];
    };
    expect(spotsJson.spots).toHaveLength(1);
    expect(spotsJson.spots[0]).toMatchObject({
      name: '备份机位',
      lat: 39.9087,
      lng: 116.4612,
      directionsDeg: [265],
      focalMin: 70,
      focalMax: 200,
      tags: ['城市'],
      notes: '蓝调',
      visitStatus: 'visited',
    });
    expect(spotsJson.spots.some((s) => s.name === 'Bob 私有')).toBe(false);

    // spots.geojson：坐标 [lng, lat]
    const geojson = JSON.parse(byName.get('spots.geojson')!.toString('utf8')) as {
      features: Array<{ geometry: { coordinates: number[] } }>;
    };
    expect(geojson.features[0].geometry.coordinates).toEqual([116.4612, 39.9087]);

    // 原图字节完全一致（不二次压缩、EXIF/GPS 等信息原样保留）
    const originalEntry = byName.get(manifest.photos[0].originalZipPath!)!;
    expect(originalEntry.equals(Buffer.from(originalBytes))).toBe(true);
    // web 档存在且非空
    expect(byName.get(manifest.photos[0].webZipPath!)!.length).toBeGreaterThan(0);
    // 不含 deleted-only 字段/其他用户
    expect(buf.includes(Buffer.from('Bob 私有'))).toBe(false);

    // 服务器不产生 backups/ 目录
    expect(existsSync(path.join(dataDir, 'backups'))).toBe(false);
  });

  it('无数据用户也可导出合法空备份；缺失文件记 warning 不崩溃', async () => {
    const empty = await bob.request('/api/me/export');
    expect(empty.status).toBe(200);
    const emptyEntries = readZip(Buffer.from(await empty.arrayBuffer()));
    const emptyManifest = JSON.parse(
      emptyEntries.find((e) => e.name === 'manifest.json')!.data.toString('utf8'),
    ) as BackupManifest;
    expect(emptyManifest.counts).toMatchObject({ spots: 1, photos: 0, originals: 0, warnings: 0 });

    // 删除 Alice 的原图文件后导出：manifest warnings 记录、originalZipPath=null，不崩溃
    const originalFiles = db
      .prepare(
        `SELECT p.file_original FROM photos p JOIN spots s ON s.id = p.spot_id
         WHERE s.owner_id = ? AND p.file_original IS NOT NULL`,
      )
      .all(alice.user.id) as Array<{ file_original: string }>;
    for (const f of originalFiles) {
      rmSync(path.join(dataDir, 'media', 'originals', f.file_original), { force: true });
    }
    const res = await alice.request('/api/me/export');
    expect(res.status).toBe(200);
    const entries = readZip(Buffer.from(await res.arrayBuffer()));
    const manifest = JSON.parse(
      entries.find((e) => e.name === 'manifest.json')!.data.toString('utf8'),
    ) as BackupManifest;
    expect(manifest.counts.warnings).toBeGreaterThan(0);
    expect(manifest.photos[0].originalZipPath).toBeNull();
    expect(manifest.warnings[0]).toContain('缺少媒体文件');
  });
});
