/**
 * 机位彻底删除与回收站保留上限（Phase 1，ADR 0002）。
 * 回收站每用户默认保留最近 20 个已删除机位；超出按删除时间倒序自动彻底删除（含三档文件）。
 */
import type { Database } from 'better-sqlite3';
import path from 'node:path';
import { unlink } from 'node:fs/promises';

interface PhotoFileRow {
  id: string;
  file_original: string | null;
  file_web: string;
  file_thumb: string;
}

/** 删除照片三档文件（容错：文件不存在不影响数据库清理） */
export async function removePhotoFiles(
  mediaDir: string,
  rows: Array<Pick<PhotoFileRow, 'file_original' | 'file_web' | 'file_thumb'>>,
): Promise<void> {
  const remove = (rel: string | null): Promise<void> => {
    if (!rel) return Promise.resolve();
    return unlink(path.join(mediaDir, rel)).catch(() => {});
  };
  const removals: Promise<void>[] = [];
  for (const p of rows) {
    removals.push(remove(p.file_original ? `originals/${p.file_original}` : null));
    removals.push(remove(`web/${p.file_web}`));
    removals.push(remove(`thumbs/${p.file_thumb}`));
  }
  // 必须 await：否则接口会在文件删除完成前返回，测试/备份可能看到残留文件
  await Promise.all(removals);
}

/** 彻底删除一个机位（调用方必须先完成归属校验）：级联删照片记录 + 清三档文件 */
export async function purgeSpotById(
  db: Database,
  mediaDir: string,
  spotId: string,
): Promise<void> {
  const photos = db
    .prepare('SELECT id, file_original, file_web, file_thumb FROM photos WHERE spot_id = ?')
    .all(spotId) as PhotoFileRow[];
  db.prepare('DELETE FROM spots WHERE id = ?').run(spotId);
  await removePhotoFiles(mediaDir, photos);
}

/** 超出保留上限时清理该用户最旧的已删除机位；返回被清理的机位 id */
export async function enforceTrashLimit(
  db: Database,
  mediaDir: string,
  ownerId: string,
  keep: number,
): Promise<string[]> {
  const limit = Math.max(1, Math.floor(keep));
  const rows = db
    .prepare(
      `SELECT id FROM spots
       WHERE owner_id = ? AND deleted_at IS NOT NULL
       ORDER BY deleted_at DESC, id DESC`,
    )
    .all(ownerId) as Array<{ id: string }>;
  const purged: string[] = [];
  for (const row of rows.slice(limit)) {
    await purgeSpotById(db, mediaDir, row.id);
    purged.push(row.id);
  }
  return purged;
}
