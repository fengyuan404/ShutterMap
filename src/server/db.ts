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

export function openDatabase(dataDir?: string): Database.Database {
  const paths = resolvePaths(dataDir);
  // 三档图片目录（§7.4）
  for (const tier of ['', 'originals', 'web', 'thumbs']) {
    mkdirSync(path.join(paths.mediaDir, tier), { recursive: true });
  }
  const db = new Database(paths.dbFile);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function migrate(db: Database.Database): void {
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
      updated_at    TEXT NOT NULL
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
  const spotCols = db.pragma('table_info(spots)') as Array<{ name: string }>;
  if (!spotCols.some((c) => c.name === 'deleted_at')) {
    db.exec('ALTER TABLE spots ADD COLUMN deleted_at TEXT');
  }

  // 老库升级（队列① 多方位）：朝向单值 → JSON 数组列。
  // direction_deg 列保留为遗留不再读写（无破坏性迁移）；老单值迁移为「数组的唯一元素」。
  if (!spotCols.some((c) => c.name === 'directions_deg')) {
    db.exec("ALTER TABLE spots ADD COLUMN directions_deg TEXT NOT NULL DEFAULT '[]'");
  }
  // 幂等回填：只补「有老单值但数组还空」的行（JSON1 由 better-sqlite3 内置提供）
  db.exec(`
    UPDATE spots SET directions_deg = json_array(direction_deg)
    WHERE direction_deg IS NOT NULL AND directions_deg = '[]'
  `);

  // 老库升级（队列② FOV 锥长）：机位属性列（米，NULL=默认 DEFAULT_FOV_LENGTH_M）；无回填（NULL 即默认）
  if (!spotCols.some((c) => c.name === 'fov_length_m')) {
    db.exec('ALTER TABLE spots ADD COLUMN fov_length_m INTEGER');
  }

  // 老库升级（队列③ 拍摄状态）：三态列，默认 unvisited（ALTER 带默认值自动覆盖存量行，零回填）
  if (!spotCols.some((c) => c.name === 'visit_status')) {
    db.exec("ALTER TABLE spots ADD COLUMN visit_status TEXT NOT NULL DEFAULT 'unvisited'");
  }

  // 老库升级（区域标记 §7.16）：标记类型列，默认 'spot'（ALTER 带默认值存量行全部保持机位语义，零回填）
  if (!spotCols.some((c) => c.name === 'kind')) {
    db.exec("ALTER TABLE spots ADD COLUMN kind TEXT NOT NULL DEFAULT 'spot'");
  }

  // 老库升级（探索机位 §7.17）：待确认点位布尔列，默认 0（存量行全部为正式机位，零回填）
  if (!spotCols.some((c) => c.name === 'is_explore')) {
    db.exec('ALTER TABLE spots ADD COLUMN is_explore INTEGER NOT NULL DEFAULT 0');
  }
}
