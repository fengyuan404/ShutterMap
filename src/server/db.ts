import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

/** 运行时数据目录（db + media）；整目录拷贝即全量备份（§7.6） */
export interface DataPaths {
  dataDir: string;
  dbFile: string;
  mediaDir: string;
}

export function resolvePaths(dataDir?: string): DataPaths {
  const dir = path.resolve(
    dataDir ?? process.env.SHUTTERMAP_DATA_DIR ?? path.join(process.cwd(), 'data'),
  );
  return {
    dataDir: dir,
    dbFile: path.join(dir, 'shuttermap.db'),
    mediaDir: path.join(dir, 'media'),
  };
}

/** 一条数据库迁移：version 必须为正整数、严格递增且只追加不修改（见 docs/adr/0004） */
export interface Migration {
  version: number;
  name: string;
  up(db: Database.Database): void;
}

/** 给已存在的表补列（老库升级专用；新库由 CREATE TABLE 直接建全） */
function ensureColumn(
  db: Database.Database,
  table: 'spots' | 'photos',
  column: string,
  definition: string,
): void {
  const cols = db.pragma(`table_info(${table})`) as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
  }
}

/**
 * 版本化数据库迁移表（2026-12-27，多用户改造 Phase 0）。
 *
 * 规则：
 * - 迁移条目只追加，不修改已发布版本的迁移内容；
 * - 每条迁移在事务内执行并写入 schema_migrations；失败整体回滚；
 * - 应用启动时自动把旧库升级到最新版本；发现数据库版本高于当前程序版本则拒绝启动（防止降级破坏数据）；
 * - 新增迁移追加到 MIGRATIONS 末尾，version 递增（1 = 初始基线，2 = Phase 1 多用户账号与隔离，……）。
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'baseline',
    up(db) {
      // 基线 = 2026-12-27 之前的当前 schema（含历史 PRAGMA+ALTER 升级的全部列）。
      // 新库直接建完整列；老库表已存在时 CREATE IF NOT EXISTS 跳过，由 ensureColumn 逐列补齐。
      db.exec(`
        CREATE TABLE IF NOT EXISTS spots (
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
          updated_at    TEXT NOT NULL,
          deleted_at    TEXT,
          directions_deg TEXT NOT NULL DEFAULT '[]',
          fov_length_m  INTEGER,
          visit_status  TEXT NOT NULL DEFAULT 'unvisited',
          kind          TEXT NOT NULL DEFAULT 'spot',
          is_explore    INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS photos (
          id            TEXT PRIMARY KEY,
          spot_id       TEXT NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
          caption       TEXT NOT NULL DEFAULT '',
          file_original TEXT,
          file_web      TEXT NOT NULL,
          file_thumb    TEXT NOT NULL,
          width         INTEGER,
          height        INTEGER,
          taken_at      TEXT,
          exif          TEXT NOT NULL DEFAULT '{}',
          created_at    TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_photos_spot ON photos(spot_id);
      `);

      // 老库升级（V2-2 回收站）：spots 加软删除列
      ensureColumn(db, 'spots', 'deleted_at', 'deleted_at TEXT');

      // 老库升级（队列① 多方位）：朝向单值 → JSON 数组列。
      // direction_deg 列保留为遗留不再读写（无破坏性迁移）；老单值迁移为「数组的唯一元素」。
      ensureColumn(db, 'spots', 'directions_deg', "directions_deg TEXT NOT NULL DEFAULT '[]'");
      // 幂等回填：只补「有老单值但数组还空」的行（JSON1 由 better-sqlite3 内置提供）
      db.exec(`
        UPDATE spots SET directions_deg = json_array(direction_deg)
        WHERE direction_deg IS NOT NULL AND directions_deg = '[]'
      `);

      // 老库升级（队列② FOV 锥长）：机位属性列（米，NULL=默认 DEFAULT_FOV_LENGTH_M）；无回填（NULL 即默认）
      ensureColumn(db, 'spots', 'fov_length_m', 'fov_length_m INTEGER');

      // 老库升级（队列③ 拍摄状态）：三态列，默认 unvisited（ALTER 带默认值自动覆盖存量行，零回填）
      ensureColumn(db, 'spots', 'visit_status', "visit_status TEXT NOT NULL DEFAULT 'unvisited'");

      // 老库升级（区域标记 §7.16）：标记类型列，默认 'spot'（ALTER 带默认值存量行全部保持机位语义，零回填）
      ensureColumn(db, 'spots', 'kind', "kind TEXT NOT NULL DEFAULT 'spot'");

      // 老库升级（探索机位 §7.17）：待确认点位布尔列，默认 0（存量行全部为正式机位，零回填）
      ensureColumn(db, 'spots', 'is_explore', 'is_explore INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    version: 2,
    name: 'multi_user_auth',
    up(db) {
      // Phase 1（ADR 0001/0004）：账号、会话与数据归属。
      // spots.owner_id 允许 NULL 仅用于老库未认领数据（对普通用户不可见，由 CLI 认领）。
      db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id                TEXT PRIMARY KEY,
          email             TEXT NOT NULL,
          username          TEXT NOT NULL,
          password_hash     TEXT NOT NULL,
          email_verified_at TEXT,
          role              TEXT NOT NULL DEFAULT 'user',
          created_at        TEXT NOT NULL,
          updated_at        TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email COLLATE NOCASE);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username COLLATE NOCASE);

        CREATE TABLE IF NOT EXISTS sessions (
          token_hash   TEXT PRIMARY KEY,
          user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at   TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          expires_at   TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
      `);
      ensureColumn(db, 'spots', 'owner_id', 'owner_id TEXT REFERENCES users(id)');
      db.exec(
        'CREATE INDEX IF NOT EXISTS idx_spots_owner_deleted ON spots(owner_id, deleted_at)',
      );
    },
  },
  {
    version: 3,
    name: 'groups_and_sharing',
    up(db) {
      // Phase 2（组与共享）：组、成员、邀请码、机位分享、每人独立拍摄状态。
      // 注意表名用 spot_groups（GROUP 是 SQL 关键字；避免 groups 在某些上下文冲突）。
      db.exec(`
        CREATE TABLE IF NOT EXISTS spot_groups (
          id          TEXT PRIMARY KEY,
          name        TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          owner_id    TEXT NOT NULL REFERENCES users(id),
          created_at  TEXT NOT NULL,
          updated_at  TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS group_members (
          group_id  TEXT NOT NULL REFERENCES spot_groups(id) ON DELETE CASCADE,
          user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role      TEXT NOT NULL DEFAULT 'member',
          joined_at TEXT NOT NULL,
          PRIMARY KEY (group_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS group_invites (
          code       TEXT PRIMARY KEY,
          group_id   TEXT NOT NULL REFERENCES spot_groups(id) ON DELETE CASCADE,
          created_by TEXT NOT NULL REFERENCES users(id),
          expires_at TEXT,
          max_uses   INTEGER,
          used_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS spot_shares (
          spot_id    TEXT NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
          group_id   TEXT NOT NULL REFERENCES spot_groups(id) ON DELETE CASCADE,
          shared_by  TEXT NOT NULL REFERENCES users(id),
          created_at TEXT NOT NULL,
          PRIMARY KEY (spot_id, group_id)
        );

        CREATE TABLE IF NOT EXISTS spot_user_status (
          spot_id      TEXT NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
          user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          visit_status TEXT NOT NULL DEFAULT 'unvisited',
          updated_at   TEXT NOT NULL,
          PRIMARY KEY (spot_id, user_id)
        );

        CREATE INDEX IF NOT EXISTS idx_spot_groups_owner ON spot_groups(owner_id);
        CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id);
        CREATE INDEX IF NOT EXISTS idx_group_invites_group ON group_invites(group_id);
        CREATE INDEX IF NOT EXISTS idx_spot_shares_group ON spot_shares(group_id);
        CREATE INDEX IF NOT EXISTS idx_spot_user_status_user ON spot_user_status(user_id);
      `);
    },
  },
  {
    version: 4,
    name: 'email_tokens',
    up(db) {
      // Phase 3B：邮箱验证 / 自助找回密码 / 修改邮箱的一次性令牌（只存 SHA-256，不存原文）
      db.exec(`
        CREATE TABLE IF NOT EXISTS email_tokens (
          token_hash TEXT PRIMARY KEY,
          user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          purpose    TEXT NOT NULL,
          payload    TEXT,
          expires_at TEXT NOT NULL,
          used_at    TEXT,
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_email_tokens_user_purpose ON email_tokens(user_id, purpose);
        CREATE INDEX IF NOT EXISTS idx_email_tokens_expires ON email_tokens(expires_at);
      `);
    },
  },
  {
    version: 5,
    name: 'email_codes',
    up(db) {
      // 2026-12-28：邮箱验证改为 6 位验证码（注册前即可发码，按邮箱而非 user_id 存储；只存加盐哈希）
      db.exec(`
        CREATE TABLE IF NOT EXISTS email_codes (
          email      TEXT PRIMARY KEY,
          code_hash  TEXT NOT NULL,
          salt       TEXT NOT NULL,
          attempts   INTEGER NOT NULL DEFAULT 0,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_email_codes_expires ON email_codes(expires_at);
      `);
    },
  },
];

/** 当前程序支持的最新 schema 版本（= 最后一次迁移的 version） */
export const CURRENT_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 0;

/** 按版本号顺序执行未应用的迁移；可注入自定义迁移列表用于测试迁移框架本身 */
export function runMigrations(
  db: Database.Database,
  migrations: readonly Migration[] = MIGRATIONS,
): number {
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  for (let i = 0; i < sorted.length; i++) {
    const m = sorted[i];
    if (!Number.isInteger(m.version) || m.version <= 0) {
      throw new Error(`无效的迁移版本号：${String(m.version)}（${m.name}）`);
    }
    if (i > 0 && m.version === sorted[i - 1].version) {
      throw new Error(`重复的迁移版本号：${m.version}`);
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      (r) => r.version,
    ),
  );
  const highestAvailable = sorted[sorted.length - 1]?.version ?? 0;
  const highestApplied = applied.size > 0 ? Math.max(...applied) : 0;
  if (highestApplied > highestAvailable) {
    throw new Error(
      `数据库 schema 版本（${highestApplied}）高于当前程序支持的版本（${highestAvailable}），拒绝启动以免破坏数据`,
    );
  }

  for (const migration of sorted) {
    if (applied.has(migration.version)) continue;
    // 每条迁移独立事务：迁移失败时回滚自身变更，也不会写入 schema_migrations
    const tx = db.transaction(() => {
      migration.up(db);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        new Date().toISOString(),
      );
    });
    tx();
    applied.add(migration.version);
  }

  return applied.size > 0 ? Math.max(...applied) : 0;
}

export function openDatabase(dataDir?: string): Database.Database {
  const paths = resolvePaths(dataDir);
  // 三档图片目录（§7.4）
  for (const tier of ['', 'originals', 'web', 'thumbs']) {
    mkdirSync(path.join(paths.mediaDir, tier), { recursive: true });
  }
  const db = new Database(paths.dbFile);
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    runMigrations(db);
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}
