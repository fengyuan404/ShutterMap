import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  CURRENT_SCHEMA_VERSION,
  MIGRATIONS,
  openDatabase,
  runMigrations,
  type Migration,
} from './db';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('数据库迁移框架（Phase 0）', () => {
  it('新库：创建完整 schema 并记录基线迁移', () => {
    const dir = makeTempDir('shuttermap-db-fresh-');
    const db = openDatabase(dir);
    try {
      const versions = (
        db.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all() as Array<{
          version: number;
          name: string;
        }>
      );
      expect(versions).toEqual([
        { version: 1, name: 'baseline' },
        { version: 2, name: 'multi_user_auth' },
        { version: 3, name: 'groups_and_sharing' },
        { version: 4, name: 'email_tokens' },
        { version: 5, name: 'email_codes' },
      ]);
      expect(CURRENT_SCHEMA_VERSION).toBe(5);

      const cols = (db.pragma('table_info(spots)') as Array<{ name: string }>).map((c) => c.name);
      for (const expected of [
        'deleted_at',
        'directions_deg',
        'fov_length_m',
        'visit_status',
        'kind',
        'is_explore',
        'owner_id',
      ]) {
        expect(cols).toContain(expected);
      }
      const tables = (
        db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
          name: string;
        }>
      ).map((r) => r.name);
      expect(tables).toEqual(
        expect.arrayContaining([
          'spots',
          'photos',
          'users',
          'sessions',
          'schema_migrations',
          'spot_groups',
          'group_members',
          'group_invites',
          'spot_shares',
          'spot_user_status',
          'email_tokens',
          'email_codes',
        ]),
      );
      const indexes = (
        db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as Array<{
          name: string;
        }>
      ).map((r) => r.name);
      expect(indexes).toEqual(
        expect.arrayContaining([
          'idx_users_email',
          'idx_users_username',
          'idx_sessions_user',
          'idx_spots_owner_deleted',
          'idx_spot_groups_owner',
          'idx_group_members_user',
          'idx_group_invites_group',
          'idx_spot_shares_group',
          'idx_spot_user_status_user',
        ]),
      );
    } finally {
      db.close();
    }
  });

  it('老库：补齐历史列、回填朝向后记录基线版本，重复打开幂等', () => {
    const dir = makeTempDir('shuttermap-db-legacy-');
    let legacy: Database.Database | null = new Database(path.join(dir, 'shuttermap.db'));
    try {
      // 模拟最早期的 spots schema（无 deleted_at / directions_deg / fov_length_m / visit_status / kind / is_explore）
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
          `INSERT INTO spots (id, name, lat, lng, direction_deg, tags, notes, created_at, updated_at)
           VALUES ('legacy01', '老机位', 39.9, 116.4, 258, '[]', '', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        )
        .run();
      legacy
        .prepare(
          `INSERT INTO spots (id, name, lat, lng, direction_deg, tags, notes, created_at, updated_at)
           VALUES ('legacy02', '无朝向老机位', 39.8, 116.3, NULL, '[]', '', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        )
        .run();
    } finally {
      legacy?.close();
      legacy = null;
    }

    const db = openDatabase(dir);
    try {
      const rows = db
        .prepare(
          'SELECT id, directions_deg, visit_status, kind, is_explore, deleted_at, owner_id FROM spots ORDER BY id',
        )
        .all() as Array<{
        id: string;
        directions_deg: string;
        visit_status: string;
        kind: string;
        is_explore: number;
        deleted_at: string | null;
        owner_id: string | null;
      }>;
      expect(rows).toHaveLength(2);
      expect(JSON.parse(rows.find((r) => r.id === 'legacy01')!.directions_deg)).toEqual([258]);
      expect(JSON.parse(rows.find((r) => r.id === 'legacy02')!.directions_deg)).toEqual([]);
      expect(rows.every((r) => r.visit_status === 'unvisited')).toBe(true);
      expect(rows.every((r) => r.kind === 'spot')).toBe(true);
      expect(rows.every((r) => r.is_explore === 0)).toBe(true);
      expect(rows.every((r) => r.deleted_at === null)).toBe(true);
      // Phase 1 迁移 v2：老数据未认领，owner_id 为 NULL（对普通用户不可见，由 CLI 认领）
      expect(rows.every((r) => r.owner_id === null)).toBe(true);

      const migCount = (
        db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get() as { n: number }
      ).n;
      expect(migCount).toBe(5);
    } finally {
      db.close();
    }

    // 再次打开不应重复执行迁移或报错
    const reopened = openDatabase(dir);
    try {
      const migCount = (
        reopened.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get() as { n: number }
      ).n;
      expect(migCount).toBe(5);
    } finally {
      reopened.close();
    }
  });

  it('按版本号顺序执行增量迁移且已应用的不重复执行', () => {
    const dir = makeTempDir('shuttermap-db-mig-');
    const db = new Database(path.join(dir, 'test.db'));
    try {
      const calls: number[] = [];
      const migrations: Migration[] = [
        {
          version: 2,
          name: 'second',
          up(d) {
            calls.push(2);
            d.exec('ALTER TABLE demo ADD COLUMN b TEXT');
          },
        },
        {
          version: 1,
          name: 'first',
          up(d) {
            calls.push(1);
            d.exec('CREATE TABLE demo (id TEXT PRIMARY KEY, a TEXT)');
          },
        },
      ];
      expect(runMigrations(db, migrations)).toBe(2);
      expect(calls).toEqual([1, 2]);
      const cols = (db.pragma('table_info(demo)') as Array<{ name: string }>).map((c) => c.name);
      expect(cols).toEqual(expect.arrayContaining(['a', 'b']));

      expect(runMigrations(db, migrations)).toBe(2);
      expect(calls).toEqual([1, 2]);
    } finally {
      db.close();
    }
  });

  it('迁移失败时整条事务回滚且不记录版本', () => {
    const dir = makeTempDir('shuttermap-db-fail-');
    const db = new Database(path.join(dir, 'test.db'));
    try {
      const broken: Migration[] = [
        { version: 1, name: 'ok', up: (d) => d.exec('CREATE TABLE a (id TEXT)') },
        {
          version: 2,
          name: 'broken',
          up(d) {
            d.exec('CREATE TABLE b (id TEXT)');
            throw new Error('boom');
          },
        },
      ];
      expect(() => runMigrations(db, broken)).toThrow('boom');
      // 1 已提交；2 的建表与版本记录一起回滚
      expect(
        db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'b'").get(),
      ).toBeUndefined();
      const applied = (
        db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{
          version: number;
        }>
      ).map((r) => r.version);
      expect(applied).toEqual([1]);

      // 修复后可继续补上 version 2
      const fixed: Migration[] = [
        broken[0],
        { version: 2, name: 'fixed', up: (d) => d.exec('CREATE TABLE b (id TEXT)') },
      ];
      expect(runMigrations(db, fixed)).toBe(2);
    } finally {
      db.close();
    }
  });

  it('数据库版本高于程序支持版本时拒绝启动', () => {
    const dir = makeTempDir('shuttermap-db-newer-');
    const db = new Database(path.join(dir, 'test.db'));
    try {
      runMigrations(db, [
        { version: 1, name: 'first', up: (d) => d.exec('CREATE TABLE t1 (id TEXT)') },
        { version: 2, name: 'second', up: (d) => d.exec('CREATE TABLE t2 (id TEXT)') },
      ]);
      expect(() =>
        runMigrations(db, [
          { version: 1, name: 'first', up: (d) => d.exec('CREATE TABLE t1 (id TEXT)') },
        ]),
      ).toThrow(/高于当前程序支持/);
    } finally {
      db.close();
    }
  });

  it('迁移列表校验：拒绝非正整数与重复版本号', () => {
    const dir = makeTempDir('shuttermap-db-invalid-');
    const db = new Database(path.join(dir, 'test.db'));
    try {
      expect(() =>
        runMigrations(db, [{ version: 0, name: 'zero', up: () => {} }]),
      ).toThrow(/无效的迁移版本号/);
      expect(() =>
        runMigrations(db, [
          { version: 1, name: 'a', up: () => {} },
          { version: 1, name: 'b', up: () => {} },
        ]),
      ).toThrow(/重复的迁移版本号/);
      expect(MIGRATIONS.length).toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });
});
