import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import { MEDIA_VARIANTS } from '../../shared/api';
import type { MediaVariant } from '../../shared/api';
import type { AppDeps } from '../mappers';
import type { ApiEnv } from '../services/auth';

const MIME: Record<string, string> = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
};

interface MediaRow {
  id: string;
  file_original: string | null;
  file_web: string;
  file_thumb: string;
}

/**
 * 受保护媒体端点（Phase 1，ADR 0004）：`GET /api/media/:photoId/:variant`
 * - 需登录（全局认证中间件）；且照片所属机位必须属于当前用户；无权限/不存在统一 404
 * - variant: web | thumb | original；不再暴露公开 /media/* 静态目录
 * - Cache-Control: private, no-store（保守策略，避免退出/撤销后缓存残留）
 */
export function mediaRoutes(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono<ApiEnv>();

  app.get('/media/:photoId/:variant', async (c) => {
    const user = c.get('user');
    const photoId = c.req.param('photoId');
    const variant = c.req.param('variant');
    if (!(MEDIA_VARIANTS as readonly string[]).includes(variant)) {
      return c.json({ error: '媒体不存在' }, 404);
    }

    const row = db
      .prepare(
        `SELECT p.id, p.file_original, p.file_web, p.file_thumb
         FROM photos p
         JOIN spots s ON s.id = p.spot_id
         WHERE p.id = ? AND s.owner_id = ?`,
      )
      .get(photoId, user.id) as MediaRow | undefined;
    if (!row) return c.json({ error: '媒体不存在' }, 404);

    const v = variant as MediaVariant;
    const rel =
      v === 'original'
        ? row.file_original
          ? path.join('originals', row.file_original)
          : null
        : v === 'web'
          ? path.join('web', row.file_web)
          : path.join('thumbs', row.file_thumb);
    if (!rel) return c.json({ error: '媒体不存在' }, 404);

    const file = path.resolve(deps.mediaDir, rel);
    if (!file.startsWith(deps.mediaDir + path.sep)) {
      return c.json({ error: '媒体不存在' }, 404);
    }

    try {
      const buf = await fs.promises.readFile(file);
      return c.body(new Uint8Array(buf), 200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'private, no-store',
      });
    } catch {
      return c.json({ error: '媒体不存在' }, 404);
    }
  });

  return app;
}
