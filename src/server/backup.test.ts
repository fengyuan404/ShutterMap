import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Hono } from 'hono';
import { existsSync } from 'node:fs';
import { mkdtempSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { openDatabase } from './db';
import { createApiApp } from './app';
import { createGeocoder } from './services/geocoder';
import {
  BACKUP_DIR_PREFIX,
  dataFingerprint,
  hasDataChanged,
  mirrorHardlink,
  resolveBackupRoot,
  runBackup,
} from './services/backup';
import type { BackupInfo, BackupResult, SpotDTO } from '../shared/api';

let dataDir: string;
let backupRoot: string;
let app: Hono;
let db: ReturnType<typeof openDatabase>;

beforeAll(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-bk-'));
  backupRoot = resolveBackupRoot(dataDir); // 与路由同源，保证指纹/列表看同一个目录
  db = openDatabase(dataDir);
  app = createApiApp({
    db,
    mediaDir: path.join(dataDir, 'media'),
    version: 'test',
    geocoder: createGeocoder(() => {
      throw new Error('测试中不应发起真实地名请求');
    }),
    tiandituKey: null,
    demoMode: false,
  });
});

afterAll(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json' },
});

async function createSpot(name: string): Promise<SpotDTO> {
  const res = await app.request('/api/spots', json({ name, lat: 30, lng: 110 }));
  expect(res.status).toBe(201);
  return (await res.json()) as SpotDTO;
}

describe('runBackup（核心服务）', () => {
  it('产物完整：db 可打开且数据一致，media 硬链接生效，meta 指纹正确', async () => {
    const spot = await createSpot('备份测试机位');
    // 造一个 media 文件
    const webDir = path.join(dataDir, 'media', 'web', '202609');
    mkdirSync(webDir, { recursive: true });
    writeFileSync(path.join(webDir, 'sample.webp'), 'fake-webp-content');

    const outcome = await runBackup(db, dataDir, backupRoot);
    expect(outcome.name.startsWith(BACKUP_DIR_PREFIX)).toBe(true);
    expect(outcome.spotCount).toBe(1);
    expect(outcome.sizeBytes).toBeGreaterThan(0);

    const dest = path.join(backupRoot, outcome.name);
    // db 可打开且数据一致
    const copy = new Database(path.join(dest, 'shuttermap.db'), { readonly: true });
    const row = copy.prepare('SELECT name FROM spots WHERE id = ?').get(spot.id) as
      | { name: string }
      | undefined;
    expect(row?.name).toBe('备份测试机位');
    copy.close();

    // 硬链接：备份文件与源文件共享同一 inode（nlink ≥ 2）
    const linkedStat = await stat(path.join(dest, 'media', 'web', '202609', 'sample.webp'));
    expect(linkedStat.nlink).toBeGreaterThanOrEqual(2);

    // meta 指纹与当前一致
    const meta = JSON.parse(await readFile(path.join(dest, 'meta.json'), 'utf8')) as {
      fingerprint: { spots: string | null };
    };
    expect(meta.fingerprint).toEqual(dataFingerprint(db));
  });

  it('超出保留数自动清理最旧（keep=3 跑 4 次，减少 IO 争用）', async () => {
    for (let i = 0; i < 4; i++) {
      await runBackup(db, dataDir, backupRoot, 3);
    }
    const names = readdirSync(backupRoot).filter((n) => n.startsWith(BACKUP_DIR_PREFIX));
    expect(names.length).toBe(3);
  });

  it('mirrorHardlink：link 失败时回退复制', async () => {
    const srcDir = path.join(dataDir, 'mirror-src');
    const destDir = path.join(dataDir, 'mirror-dest');
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(path.join(srcDir, 'a.txt'), 'aaa');
    const failingLink = async () => {
      throw new Error('EXDEV: cross-device link');
    };
    const r = await mirrorHardlink(srcDir, destDir, failingLink);
    expect(r.copied).toBe(1);
    expect(existsSync(path.join(destDir, 'a.txt'))).toBe(true);
  });
});

describe('POST /api/backups（指纹与无变化提示）', () => {
  it('数据有变化 → changed:true；无变化 → changed:false', async () => {
    // 前面用例已备份过最新状态 → 无变化
    const res1 = await app.request('/api/backups', { method: 'POST' });
    expect(res1.status).toBe(200);
    const body1 = (await res1.json()) as BackupResult;
    expect(body1.changed).toBe(false);

    // 新增机位 → 有变化
    await createSpot('触发变更机位');
    const res2 = await app.request('/api/backups', { method: 'POST' });
    const body2 = (await res2.json()) as BackupResult;
    expect(body2.changed).toBe(true);
    expect(body2.name).toBeTruthy();
    expect(body2.spotCount).toBeGreaterThan(0);
  });

  it('hasDataChanged 与指纹一致性', async () => {
    expect(await hasDataChanged(db, backupRoot)).toBe(false);
    await createSpot('再变一次');
    expect(await hasDataChanged(db, backupRoot)).toBe(true);
  });
});

describe('GET /api/backups', () => {
  it('返回列表且字段符合 BackupInfo 契约（新→旧）', async () => {
    const res = await app.request('/api/backups');
    expect(res.status).toBe(200);
    const list = (await res.json()) as BackupInfo[];
    expect(list.length).toBeGreaterThanOrEqual(2);
    for (const b of list) {
      expect(b.name.startsWith(BACKUP_DIR_PREFIX)).toBe(true);
      expect(typeof b.sizeBytes).toBe('number');
      expect(typeof b.spotCount).toBe('number');
      expect(new Date(b.createdAt).toISOString()).toBe(b.createdAt);
    }
    expect(list[0].name >= list[1].name).toBe(true);
  });
});
