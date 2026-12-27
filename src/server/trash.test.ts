import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from './db';
import { createApiApp } from './app';
import type { ApiApp, TestClient } from './testHelpers';
import { registerUser } from './testHelpers';
import { createGeocoder } from './services/geocoder';
import { claimLegacySpots, findUserByEmail, resetUserPassword } from './services/users';
import type { SpotDTO } from '../shared/api';
import { loginClient } from './testHelpers';

let dataDir: string;
let app: ApiApp;
let db: ReturnType<typeof openDatabase>;
let client: TestClient;

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-trash-'));
  db = openDatabase(dataDir);
  app = createApiApp({
    db,
    mediaDir: path.join(dataDir, 'media'),
    version: 'test',
    geocoder: createGeocoder(() => {
      throw new Error('测试中不应发起真实地名请求');
    }),
    tiandituKey: null,
    trashKeepPerUser: 20,
  });
  client = await registerUser(app, db);
});

afterAll(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('回收站保留上限（Phase 1，ADR 0002）', () => {
  it('每用户保留最近 20 个已删除机位，超出自动彻底删除最旧（含图片文件）', async () => {
    const created: SpotDTO[] = [];
    for (let i = 0; i < 21; i++) {
      const res = await client.json('/api/spots', { name: `回收站条目 ${i}`, lat: 30 + i * 0.01, lng: 110 });
      expect(res.status).toBe(201);
      created.push((await res.json()) as SpotDTO);
    }

    // 给最旧的机位造一条照片记录 + 文件（超出上限时应随最旧条目一起被清掉）
    const mediaDir = path.join(dataDir, 'media');
    const rel = 'web/test/oldest.webp';
    mkdirSync(path.dirname(path.join(mediaDir, rel)), { recursive: true });
    writeFileSync(path.join(mediaDir, rel), 'old');
    db.prepare(
      `INSERT INTO photos (id, spot_id, file_web, file_thumb, exif, created_at)
       VALUES ('oldestph1', ?, 'test/oldest.webp', 'test/oldest.webp', '{}', ?)`,
    ).run(created[0].id, new Date().toISOString());

    for (const s of created) {
      const del = await client.request(`/api/spots/${s.id}`, { method: 'DELETE' });
      expect(del.status).toBe(204);
    }

    const trash = (await (await client.request('/api/spots?deleted=1')).json()) as SpotDTO[];
    expect(trash).toHaveLength(20);
    // 最旧的第 0 条已被自动彻底删除（记录 + 文件），其余 1..20 保留
    expect(trash.map((s) => s.id)).not.toContain(created[0].id);
    expect(trash.map((s) => s.id)).toContain(created[1].id);
    expect(trash.map((s) => s.id)).toContain(created[20].id);
    expect(existsSync(path.join(mediaDir, rel))).toBe(false);

    // 其他用户不受影响
    const other = await registerUser(app, db);
    const otherTrash = (await (await other.request('/api/spots?deleted=1')).json()) as SpotDTO[];
    expect(otherTrash).toHaveLength(0);
  });

  it('同一毫秒连续删除时，仍按实际删除顺序清理最旧条目', async () => {
    const user = await registerUser(app, db);
    vi.useFakeTimers({ now: new Date() });
    try {
      const created: SpotDTO[] = [];
      for (let i = 0; i < 21; i++) {
        const res = await user.json('/api/spots', { name: `同毫秒条目 ${i}`, lat: 20 + i * 0.01, lng: 100 });
        expect(res.status).toBe(201);
        created.push((await res.json()) as SpotDTO);
      }
      // 冻结时间：21 次 DELETE 的 Date.now() 完全相同
      for (const s of created) {
        const del = await user.request(`/api/spots/${s.id}`, { method: 'DELETE' });
        expect(del.status).toBe(204);
      }
      const trash = (await (await user.request('/api/spots?deleted=1')).json()) as SpotDTO[];
      expect(trash).toHaveLength(20);
      expect(trash.map((s) => s.id)).not.toContain(created[0].id);
      expect(trash.map((s) => s.id)).toContain(created[1].id);
      expect(trash.map((s) => s.id)).toContain(created[20].id);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('用户服务与 CLI 辅助（Phase 1）', () => {
  it('claimLegacySpots：未认领（owner_id NULL）的旧机位认领到指定账号；之前对用户不可见', async () => {
    db.prepare(
      `INSERT INTO spots (id, name, lat, lng, tags, notes, created_at, updated_at)
       VALUES ('legacy01', '老数据机位', 39.9, 116.4, '[]', '', ?, ?)`,
    ).run(new Date().toISOString(), new Date().toISOString());

    const listBefore = (await (await client.request('/api/spots')).json()) as SpotDTO[];
    expect(listBefore.some((s) => s.id === 'legacy01')).toBe(false);

    const result = claimLegacySpots(db, client.user.email);
    expect(result.claimed).toBe(1);
    expect(result.userId).toBe(client.user.id);

    const listAfter = (await (await client.request('/api/spots')).json()) as SpotDTO[];
    expect(listAfter.some((s) => s.id === 'legacy01')).toBe(true);

    expect(() => claimLegacySpots(db, 'nobody@example.com')).toThrow(/找不到用户/);
  });

  it('resetUserPassword：重置密码并吊销全部会话；新密码可登录', async () => {
    const target = await registerUser(app, db, { email: 'reset@example.com', username: 'resetuser' });
    expect(findUserByEmail(db, 'reset@example.com')).toBeTruthy();

    expect(await resetUserPassword(db, 'reset@example.com', 'brandnewpass1')).toBe(true);
    expect(await resetUserPassword(db, 'nobody@example.com', 'brandnewpass1')).toBe(false);

    // 旧会话失效
    expect((await app.request('/api/auth/me', { headers: { cookie: target.cookie } })).status).toBe(401);
    // 旧密码失败、新密码成功
    const oldLogin = await app.request(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify({ email: 'reset@example.com', password: 'password123' }), headers: { 'content-type': 'application/json', origin: 'http://localhost' } },
    );
    expect(oldLogin.status).toBe(401);
    const fresh = await loginClient(app, 'reset@example.com', 'brandnewpass1');
    expect(fresh.user.email).toBe('reset@example.com');
  });
});
