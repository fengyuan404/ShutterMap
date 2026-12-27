import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { PhotoUpdateInput } from '../../shared/api';
import type { PhotoDTO } from '../../shared/api';
import type { AppDeps, PhotoRow } from '../mappers';
import { toPhotoDTO } from '../mappers';
import { parseExif } from '../services/exif';
import type { ApiEnv } from '../services/auth';
import { findPhotoAccess, findSpotAccess, findVisibleSpot } from '../services/access';
import { removePhotoFiles } from '../services/spotCleanup';
import {
  MAX_FILE_BYTES,
  UnsupportedImageError,
  isAllowedFilename,
  storePhoto,
} from '../services/images';

export function photoRoutes(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono<ApiEnv>();

  // GET /api/spots/:id/photos —— 所有者（含回收站）与共享成员（仅未删除机位）均可查看
  app.get('/spots/:id/photos', (c) => {
    const user = c.get('user');
    const spotId = c.req.param('id');
    const visible = findVisibleSpot(db, user.id, spotId);
    if (!visible) return c.json({ error: '机位不存在' }, 404);
    const rows = db
      .prepare('SELECT * FROM photos WHERE spot_id = ? ORDER BY created_at DESC, id DESC')
      .all(spotId) as PhotoRow[];
    return c.json(rows.map((r) => toPhotoDTO(r, visible.row.cover_photo_id)));
  });

  // POST /api/spots/:id/photos —— 仅所有者可上传（共享成员 403）；回收站中的机位不可上传
  app.post('/spots/:id/photos', async (c) => {
    const user = c.get('user');
    const spotId = c.req.param('id');
    const access = findSpotAccess(db, user.id, spotId);
    if (!access) return c.json({ error: '机位不存在' }, 404);
    if (access.access !== 'owner') {
      return c.json({ error: '只有发布者可以上传样张' }, 403);
    }
    if (access.deletedAt != null) return c.json({ error: '机位不存在' }, 404);
    const spot = db
      .prepare('SELECT id, cover_photo_id FROM spots WHERE id = ? AND owner_id = ?')
      .get(spotId, user.id) as { id: string; cover_photo_id: string | null };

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
          await removePhotoFiles(deps.mediaDir, [row]);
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

  // PATCH /api/photos/:id —— caption / isCover（仅照片所属机位所有者；共享成员 403）
  app.patch('/photos/:id', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const found = findPhotoAccess(db, user.id, id);
    if (!found) return c.json({ error: '样张不存在' }, 404);
    if (found.access !== 'owner') return c.json({ error: '只有发布者可以修改样张' }, 403);
    const row = found.photo;

    const body = await c.req.json().catch(() => null);
    const parsed = PhotoUpdateInput.safeParse(body);
    if (!parsed.success) return c.json({ error: '入参校验失败' }, 400);
    const { caption, isCover } = parsed.data;

    if (caption != null) {
      db.prepare('UPDATE photos SET caption = ? WHERE id = ?').run(caption, id);
    }
    if (isCover === true) {
      db.prepare('UPDATE spots SET cover_photo_id = ? WHERE id = ? AND owner_id = ?').run(
        id,
        row.spot_id,
        user.id,
      );
    } else if (isCover === false) {
      db.prepare(
        'UPDATE spots SET cover_photo_id = NULL WHERE cover_photo_id = ? AND owner_id = ?',
      ).run(id, user.id);
    }

    const spot = db
      .prepare('SELECT cover_photo_id FROM spots WHERE id = ? AND owner_id = ?')
      .get(row.spot_id, user.id) as { cover_photo_id: string | null };
    const updated = db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as PhotoRow;
    return c.json(toPhotoDTO(updated, spot.cover_photo_id));
  });

  // DELETE /api/photos/:id —— 删记录 + 三档文件；仅所有者
  app.delete('/photos/:id', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const found = findPhotoAccess(db, user.id, id);
    if (!found) return c.json({ error: '样张不存在' }, 404);
    if (found.access !== 'owner') return c.json({ error: '只有发布者可以删除样张' }, 403);
    const row = found.photo;
    await removePhotoFiles(deps.mediaDir, [row]); // 等待清理完成，避免半删状态
    db.prepare('DELETE FROM photos WHERE id = ?').run(id);
    db.prepare('UPDATE spots SET cover_photo_id = NULL WHERE cover_photo_id = ?').run(id);
    return c.body(null, 204);
  });

  return app;
}
