/**
 * 备份服务（§7.6）：SQLite 在线备份 + media 硬链接镜像。
 * - db 用 better-sqlite3 官方 backup() API，写入中备份不会损坏（WAL 安全）
 * - media 文件内容不可变（随机 id，只增删），优先 fs.link() 硬链接——多份备份共享磁盘块，
 *   零拷贝零额外占用；跨卷/硬链接失败自动回退 fs.copyFile()
 * - 保留最近 BACKUP_KEEP（默认 20）份，超出自动清理最旧
 */
import Database from 'better-sqlite3';
import {
  copyFile,
  link,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const BACKUP_DIR_PREFIX = 'shuttermap-';
const DB_FILE = 'shuttermap.db';
const META_FILE = 'meta.json';

export const DEFAULT_KEEP = Math.max(1, Number(process.env.BACKUP_KEEP ?? 20));

export interface DataFingerprint {
  /** spots 表 MAX(updated_at)；空表为 null */
  spots: string | null;
  /** photos 表 MAX(created_at)；空表为 null */
  photos: string | null;
}

interface BackupMeta {
  createdAt: string;
  spotCount: number;
  fingerprint: DataFingerprint;
}

export interface BackupOutcome {
  name: string;
  createdAt: string;
  sizeBytes: number;
  spotCount: number;
}

/** 备份根目录：默认与数据目录同盘的 <data>/../backups（同盘才能硬链接） */
export function resolveBackupRoot(dataDir: string): string {
  return process.env.SHUTTERMAP_BACKUP_DIR ?? path.join(dataDir, '..', 'backups');
}

export function dataFingerprint(db: Database.Database): DataFingerprint {
  const spots = (db.prepare('SELECT MAX(updated_at) AS v FROM spots').get() as { v: string | null }).v;
  const photos = (db.prepare('SELECT MAX(created_at) AS v FROM photos').get() as { v: string | null }).v;
  return { spots, photos };
}

/** 与最近一份备份的指纹比对；从未备份过视为有变化 */
export async function hasDataChanged(db: Database.Database, backupRoot: string): Promise<boolean> {
  const latest = await readLatestMeta(backupRoot);
  if (!latest) return true;
  return JSON.stringify(latest.fingerprint) !== JSON.stringify(dataFingerprint(db));
}

/**
 * 递归镜像目录：文件优先硬链接，失败回退复制。linkImpl 可注入用于测试回退分支。
 */
export async function mirrorHardlink(
  srcDir: string,
  destDir: string,
  linkImpl: typeof link = link,
): Promise<{ linked: number; copied: number }> {
  await mkdir(destDir, { recursive: true });
  let linked = 0;
  let copied = 0;
  for (const entry of await readdir(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      const r = await mirrorHardlink(src, dest, linkImpl);
      linked += r.linked;
      copied += r.copied;
    } else if (entry.isFile()) {
      try {
        await linkImpl(src, dest);
        linked += 1;
      } catch {
        await copyFile(src, dest);
        copied += 1;
      }
    }
  }
  return { linked, copied };
}

/** 一次备份：db 在线备份 + media 硬链接镜像 + meta 指纹 + 滚动清理 */
export async function runBackup(
  db: Database.Database,
  dataDir: string,
  backupRoot: string,
  keep: number = DEFAULT_KEEP,
): Promise<BackupOutcome> {
  const createdAt = new Date().toISOString();
  const name = `${BACKUP_DIR_PREFIX}${stamp()}`;
  const dest = path.join(backupRoot, name);
  await mkdir(dest, { recursive: true });

  await db.backup(path.join(dest, DB_FILE));

  const mediaDir = path.join(dataDir, 'media');
  if (existsSync(mediaDir)) {
    await mirrorHardlink(mediaDir, path.join(dest, 'media'));
  }

  const spotCount = (db.prepare('SELECT COUNT(*) AS n FROM spots').get() as { n: number }).n;
  const meta: BackupMeta = { createdAt, spotCount, fingerprint: dataFingerprint(db) };
  await writeFile(path.join(dest, META_FILE), JSON.stringify(meta, null, 2), 'utf8');

  await pruneBackups(backupRoot, keep);

  return { name, createdAt, sizeBytes: await dirSize(dest), spotCount };
}

/** 列出全部备份（新→旧），摘要来自 meta.json；meta 缺失时以目录 mtime 兜底 */
export async function listBackups(backupRoot: string): Promise<
  Array<{ name: string; createdAt: string; sizeBytes: number; spotCount: number }>
> {
  if (!existsSync(backupRoot)) return [];
  const names = (await readdir(backupRoot, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && e.name.startsWith(BACKUP_DIR_PREFIX))
    .map((e) => e.name)
    .sort()
    .reverse();

  const out = [];
  for (const name of names) {
    const dir = path.join(backupRoot, name);
    if (!existsSync(path.join(dir, DB_FILE))) continue;
    let createdAt = '';
    let spotCount = 0;
    try {
      const meta = JSON.parse(await readFile(path.join(dir, META_FILE), 'utf8')) as BackupMeta;
      createdAt = meta.createdAt;
      spotCount = meta.spotCount;
    } catch {
      createdAt = (await stat(dir)).mtime.toISOString();
    }
    out.push({ name, createdAt, spotCount, sizeBytes: await dirSize(dir) });
  }
  return out;
}

async function readLatestMeta(backupRoot: string): Promise<BackupMeta | null> {
  if (!existsSync(backupRoot)) return null;
  const names = (await readdir(backupRoot, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && e.name.startsWith(BACKUP_DIR_PREFIX))
    .map((e) => e.name)
    .sort()
    .reverse();
  for (const name of names) {
    const metaFile = path.join(backupRoot, name, META_FILE);
    if (!existsSync(metaFile)) continue;
    try {
      return JSON.parse(await readFile(metaFile, 'utf8')) as BackupMeta;
    } catch {
      /* 读坏了就继续找更旧的 */
    }
  }
  return null;
}

async function pruneBackups(backupRoot: string, keep: number): Promise<void> {
  if (!existsSync(backupRoot)) return;
  const names = (await readdir(backupRoot, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && e.name.startsWith(BACKUP_DIR_PREFIX))
    .map((e) => e.name)
    .sort()
    .reverse();
  for (const name of names.slice(keep)) {
    await rm(path.join(backupRoot, name), { recursive: true, force: true });
  }
}

async function dirSize(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await dirSize(p);
    else total += (await stat(p)).size;
  }
  return total;
}

/** 本地时间戳：20260905-153000-123（毫秒段保证同秒多次备份不重名，字典序=时间序） */
function stamp(d = new Date()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return (
    `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}` +
    `-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}` +
    `-${p(d.getMilliseconds(), 3)}`
  );
}

// CLI：pnpm backup（手动兜底）
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { resolvePaths, openDatabase } = await import('../db');
  const paths = resolvePaths();
  const db = openDatabase();
  try {
    const outcome = await runBackup(db, paths.dataDir, resolveBackupRoot(paths.dataDir));
    console.log(
      `备份完成：${outcome.name}（${(outcome.sizeBytes / 1024 / 1024).toFixed(1)} MB，${outcome.spotCount} 个机位）`,
    );
  } finally {
    db.close();
  }
}
