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
import { buildZip, readZip } from './services/zip';
import type { BackupManifest } from '../shared/backup';
import type { ImportBackupResult, PhotoDTO, SpotDTO } from '../shared/api';

let dataDir: string;
let app: ApiApp;
let db: ReturnType<typeof openDatabase>;
let alice: TestClient;
let bob: TestClient;

const asBlobPart = (data: Uint8Array): BlobPart => data as unknown as BlobPart;

async function jpegWithGps(): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width: 160, height: 100, channels: 3, background: { r: 30, g: 160, b: 90 } },
    })
      .jpeg({ quality: 88 })
      .withExif({
        IFD0: { Make: 'ImportCam', Model: 'IM1' },
        IFD3: {
          GPSLatitudeRef: 'N',
          GPSLatitude: '39/1 54/1 0/1',
          GPSLongitudeRef: 'E',
          GPSLongitude: '116/1 27/1 0/1',
        },
      })
      .toBuffer(),
  );
}

async function upload(
  client: TestClient,
  spotId: string,
  data: Uint8Array,
  name = 'original.jpg',
): Promise<PhotoDTO> {
  const form = new FormData();
  form.append('files[]', new File([asBlobPart(data)], name));
  const res = await client.request(`/api/spots/${spotId}/photos`, { method: 'POST', body: form });
  expect(res.status).toBe(201);
  return ((await res.json()) as PhotoDTO[])[0];
}

async function exportBackup(client: TestClient): Promise<Buffer> {
  const res = await client.request('/api/me/export');
  expect(res.status).toBe(200);
  return Buffer.from(await res.arrayBuffer());
}

async function importBackup(client: TestClient, zipBuf: Buffer): Promise<Response> {
  const form = new FormData();
  form.append('file', new File([asBlobPart(zipBuf)], 'backup.zip', { type: 'application/zip' }));
  return client.request('/api/me/import', { method: 'POST', body: form });
}

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-import-'));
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
  alice = await registerUser(app, { email: 'alice-import@example.com', username: 'aliceimp' });
  bob = await registerUser(app, { email: 'bob-import@example.com', username: 'bobimp' });
});

afterAll(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('POST /api/me/import（Phase 2 备份导入恢复）', () => {
  let originalSpot: SpotDTO;
  let originalPhoto: PhotoDTO;
  let originalBytes: Uint8Array;

  it('导出 → 另一账号导入：机位字段/照片/原图字节/封面恢复，且不覆盖已有数据', async () => {
    const spotRes = await alice.json('/api/spots', {
      name: '导入测试机位',
      lat: 39.9087,
      lng: 116.4612,
      directionsDeg: [265],
      fovLengthM: 800,
      focalMin: 70,
      focalMax: 200,
      tags: ['城市', '夜景'],
      notes: '蓝调时刻',
      visitStatus: 'visited',
      kind: 'spot',
    });
    expect(spotRes.status).toBe(201);
    originalSpot = (await spotRes.json()) as SpotDTO;
    originalBytes = await jpegWithGps();
    originalPhoto = await upload(alice, originalSpot.id, originalBytes);
    const patch = await alice.json(
      `/api/photos/${originalPhoto.id}`,
      { caption: '封面说明' },
      'PATCH',
    );
    expect(patch.status).toBe(200);

    const zip = await exportBackup(alice);
    const res = await importBackup(bob, zip);
    expect(res.status).toBe(200);
    const result = (await res.json()) as ImportBackupResult;
    expect(result.imported).toEqual({ spots: 1, photos: 1 });
    expect(result.warnings).toEqual([]);

    const bSpots = (await (await bob.request('/api/spots')).json()) as SpotDTO[];
    expect(bSpots).toHaveLength(1);
    const importedSpot = bSpots[0];
    expect(importedSpot.id).not.toBe(originalSpot.id);
    expect(importedSpot).toMatchObject({
      name: '导入测试机位',
      lat: 39.9087,
      lng: 116.4612,
      directionsDeg: [265],
      fovLengthM: 800,
      focalMin: 70,
      focalMax: 200,
      tags: ['城市', '夜景'],
      notes: '蓝调时刻',
      visitStatus: 'visited',
      kind: 'spot',
      photoCount: 1,
    });
    expect(importedSpot.createdAt).toBe(originalSpot.createdAt);
    expect(importedSpot.coverPhotoId).toBeTruthy();
    expect(importedSpot.coverThumbUrl).toMatch(/^\/api\/media\/[A-Za-z0-9_-]{8}\/thumb$/);

    const bPhotos = (await (
      await bob.request(`/api/spots/${importedSpot.id}/photos`)
    ).json()) as PhotoDTO[];
    expect(bPhotos).toHaveLength(1);
    const importedPhoto = bPhotos[0];
    expect(importedPhoto.id).not.toBe(originalPhoto.id);
    expect(importedPhoto.spotId).toBe(importedSpot.id);
    expect(importedPhoto.caption).toBe('封面说明');
    expect(importedPhoto.isCover).toBe(true);
    // 原图字节原样恢复（包含 EXIF/GPS）
    const origRes = await bob.request(importedPhoto.fileOriginal!);
    expect(origRes.status).toBe(200);
    const restoredBytes = Buffer.from(await origRes.arrayBuffer());
    expect(restoredBytes.equals(Buffer.from(originalBytes))).toBe(true);
    // web/thumb 可读
    expect((await bob.request(importedPhoto.fileWeb)).status).toBe(200);
    expect((await bob.request(importedPhoto.fileThumb)).status).toBe(200);

    // 原有账号数据未被覆盖：Alice 仍只有自己那一条
    const aSpots = (await (await alice.request('/api/spots')).json()) as SpotDTO[];
    expect(aSpots.map((s) => s.id)).toEqual([originalSpot.id]);

    // 再次导入同一备份到 Bob → 新建重复条目，不覆盖已有
    const res2 = await importBackup(bob, zip);
    expect(res2.status).toBe(200);
    const result2 = (await res2.json()) as ImportBackupResult;
    expect(result2.imported).toEqual({ spots: 1, photos: 1 });
    const bSpots2 = (await (await bob.request('/api/spots')).json()) as SpotDTO[];
    expect(bSpots2).toHaveLength(2);
    expect(new Set(bSpots2.map((s) => s.id)).size).toBe(2);
  });

  it('反例：未登录 401、缺少文件 400、非 zip 400', async () => {
    const unauth = await app.request('/api/me/import', { method: 'POST' });
    expect(unauth.status).toBe(401);

    const noFileForm = new FormData();
    noFileForm.append('other', 'x');
    const noFile = await bob.request('/api/me/import', { method: 'POST', body: noFileForm });
    expect(noFile.status).toBe(400);

    const notZip = await importBackup(bob, Buffer.from('not a zip'));
    expect(notZip.status).toBe(400);
    expect(((await notZip.json()) as { error: string }).error).toMatch(/zip/i);
  });

  it('反例：manifest/schemaVersion 不合法或路径穿越 → 400', async () => {
    const wrongSchema = buildZip([
      {
        name: 'manifest.json',
        data: Buffer.from(
          JSON.stringify({ format: 'shuttermap-backup', schemaVersion: 99, photos: [] }),
        ),
      },
      { name: 'spots.json', data: Buffer.from(JSON.stringify({ spots: [] })) },
    ]);
    const r1 = await importBackup(bob, wrongSchema);
    expect(r1.status).toBe(400);

    const traversal = buildZip([
      {
        name: 'manifest.json',
        data: Buffer.from(
          JSON.stringify({ format: 'shuttermap-backup', schemaVersion: 1, photos: [] }),
        ),
      },
      { name: 'spots.json', data: Buffer.from(JSON.stringify({ spots: [] })) },
      { name: '../evil.txt', data: Buffer.from('evil') },
    ]);
    const r2 = await importBackup(bob, traversal);
    expect(r2.status).toBe(400);
    expect(((await r2.json()) as { error: string }).error).toContain('非法路径');

    const badJson = buildZip([
      { name: 'manifest.json', data: Buffer.from('{bad') },
      { name: 'spots.json', data: Buffer.from(JSON.stringify({ spots: [] })) },
    ]);
    const r3 = await importBackup(bob, badJson);
    expect(r3.status).toBe(400);
  });

  it('缺失媒体条目：机位仍导入，照片跳过并给出 warning', async () => {
    const zip = await exportBackup(alice);
    const entries = readZip(zip).filter((e) => !e.name.startsWith('media/'));
    const stripped = buildZip(entries);
    const res = await importBackup(bob, stripped);
    expect(res.status).toBe(200);
    const result = (await res.json()) as ImportBackupResult;
    expect(result.imported.spots).toBe(1);
    expect(result.imported.photos).toBe(0);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('导出的 manifest 仍为 schemaVersion 1，可被导入识别', async () => {
    const entries = readZip(await exportBackup(alice));
    const manifest = JSON.parse(
      entries.find((e) => e.name === 'manifest.json')!.data.toString('utf8'),
    ) as BackupManifest;
    expect(manifest.format).toBe('shuttermap-backup');
    expect(manifest.schemaVersion).toBe(1);
  });
});
