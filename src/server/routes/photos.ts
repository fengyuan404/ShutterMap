import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import path from 'node:path';
import { unlink } from 'node:fs/promises';
import { PhotoUpdateInput } from '../../shared/api';
import type { PhotoDTO } from '../../shared/api';
import type { AppDeps, PhotoRow } from '../mappers';
import { toPhotoDTO } from '../mappers';
import { parseExif } from '../services/exif';
import {
  MAX_FILE_BYTES,
  UnsupportedImageError,
  isAllowedFilename,
  storePhoto,
} from '../services/images';

export function photoRoutes(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono();

  const removeFiles = async (row: {
    file_original: string | null;
    file_web: string;
    file_thumb: string;
  }): Promise<void> => {
    const tryUnlink = (rel: string) => unlink(path.join(deps.mediaDir, rel)).catch(() => {});
    await Promise.all([
      tryUnlink(path.join('web', row.file_web)),
      tryUnlink(path.join('thumbs', row.file_thumb)),
      ...(row.file_original ? [tryUnlink(path.join('originals', row.file_original))] : []),
    ]);
  };

  // GET /api/spots/:id/photos —— 契约补充端点（§6.1 仅列上传；无列表端点则刷新后无法展示）
  app.get('/spots/:id/photos', (c) => {
    const spotId = c.req.param('id');
    const spot = db.prepare('SELECT id, cover_photo_id FROM spots WHERE id = ?').get(spotId) as
      | { id: string; cover_photo_id: string | null }
      | undefined;
    if (!spot) return c.json({ error: '机位不存在' }, 404);
    const rows = db
      .prepare('SELECT * FROM photos WHERE spot_id = ? ORDER BY created_at DESC, id DESC')
      .all(spotId) as PhotoRow[];
    return c.json(rows.map((r) => toPhotoDTO(r, spot.cover_photo_id)));
  });

  // POST /api/spots/:id/photos —— multipart files[]（+ 可选 captions[]，MVP 暂存说明为空）
  // 回收站中的机位不可上传
  app.post('/spots/:id/photos', async (c) => {
    const spotId = c.req.param('id');
    const spot = db
      .prepare('SELECT id, cover_photo_id FROM spots WHERE id = ? AND deleted_at IS NULL')
      .get(spotId) as
      | { id: string; cover_photo_id: string | null }
      | undefined;
    if (!spot) return c.json({ error: '机位不存在' }, 404);

    const body = await c.req.parseBody({ all: true }).catch(() => null);
    if (!body) return c.json({ error: '请求体不是合法的 multipart 表单' }, 400);
    const rawFiles = body['files[]'];
    const files = (Array.isArray(rawFiles) ? rawFiles : [rawFiles]).filter(
      (v): v is File => v instanceof File,
    );
    if (files.length === 0) return c.json({ error: '缺少文件字段 files[]' }, 400);
    if (files.length > 30) return c.json({ error: '单次最多上传 30 张' }, 400);

    // 先整体校验类型与大小，再逐张处理
    for (const f of files) {
      if (!isAllowedFilename(f.name)) {
        return c.json({ error: `不支持的文件类型：${f.name}（仅支持 jpg/png/webp/heic/heif）` }, 400);
      }
      if (f.size > MAX_FILE_BYTES) {
        return c.json({ error: `文件过大（>50MB）：${f.name}` }, 413);
      }
    }

    const created: PhotoDTO[] = [];
    const writtenIds: string[] = [];
    const originalCover = spot.cover_photo_id;
    try {
      for (const f of files) {
        const id = nanoid(8);
        const buf = Buffer.from(await f.arrayBuffer());
        const stored = await storePhoto(deps.mediaDir, id, buf, f.name);
        const { takenAt, exif } = await parseExif(buf);
        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO photos (id, spot_id, caption, file_original, file_web, file_thumb, width, height, taken_at, exif, created_at)
           VALUES (@id, @spotId, @caption, @fileOriginal, @fileWeb, @fileThumb, @width, @height, @takenAt, @exif, @createdAt)`,
        ).run({
          id,
          spotId,
          caption: '',
          fileOriginal: stored.fileOriginal,
          fileWeb: stored.fileWeb,
          fileThumb: stored.fileThumb,
          width: stored.width,
          height: stored.height,
          takenAt,
          exif: JSON.stringify(exif),
          createdAt: now,
        });
        writtenIds.push(id);
        // 机位还没有封面时，第一张自动成为封面
        if (!spot.cover_photo_id && created.length === 0) {
          db.prepare('UPDATE spots SET cover_photo_id = ? WHERE id = ?').run(id, spotId);
          spot.cover_photo_id = id;
        }
        const row = db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as PhotoRow;
        created.push(toPhotoDTO(row, spot.cover_photo_id));
      }
    } catch (err) {
      // 回滚已落盘的文件与自动封面，避免留孤儿数据
      for (const id of writtenIds) {
        const row = db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as PhotoRow | undefined;
        if (row) {
          await removeFiles(row);
          db.prepare('DELETE FROM photos WHERE id = ?').run(id);
        }
      }
      if (spot.cover_photo_id !== originalCover) {
        db.prepare('UPDATE spots SET cover_photo_id = ? WHERE id = ?').run(originalCover, spotId);
      }
      if (err instanceof UnsupportedImageError) return c.json({ error: err.message }, 400);
      throw err;
    }

    return c.json(created, 201);
  });

  // PATCH /api/photos/:id —— caption / isCover
  app.patch('/photos/:id', async (c) => {
    const id = c.req.param('id');
    const row = db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as PhotoRow | undefined;
    if (!row) return c.json({ error: '样张不存在' }, 404);

    const body = await c.req.json().catch(() => null);
    const parsed = PhotoUpdateInput.safeParse(body);
    if (!parsed.success) return c.json({ error: '入参校验失败' }, 400);
    const { caption, isCover } = parsed.data;

    if (caption != null) {
      db.prepare('UPDATE photos SET caption = ? WHERE id = ?').run(caption, id);
    }
    if (isCover === true) {
      db.prepare('UPDATE spots SET cover_photo_id = ? WHERE id = ?').run(id, row.spot_id);
    } else if (isCover === false) {
      db.prepare('UPDATE spots SET cover_photo_id = NULL WHERE cover_photo_id = ?').run(id);
    }

    const spot = db
      .prepare('SELECT cover_photo_id FROM spots WHERE id = ?')
      .get(row.spot_id) as { cover_photo_id: string | null };
    const updated = db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as PhotoRow;
    return c.json(toPhotoDTO(updated, spot.cover_photo_id));
  });

  // DELETE /api/photos/:id —— 删记录 + 三档文件；若是封面则清空机位封面
  app.delete('/photos/:id', async (c) => {
    const id = c.req.param('id');
    const row = db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as PhotoRow | undefined;
    if (!row) return c.json({ error: '样张不存在' }, 404);
    await removeFiles(row); // 等待文件清理完成，避免测试/备份读到半删状态
    db.prepare('DELETE FROM photos WHERE id = ?').run(id);
    db.prepare('UPDATE spots SET cover_photo_id = NULL WHERE cover_photo_id = ?').run(id);
    return c.body(null, 204);
  });

  return app;
}
