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
}
