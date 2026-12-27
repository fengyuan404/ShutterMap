import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import { MEDIA_VARIANTS } from '../../shared/api';
import type { MediaVariant } from '../../shared/api';
import type { AppDeps } from '../mappers';
import type { ApiEnv } from '../services/auth';
import { findPhotoAccess } from '../services/access';

const MIME: Record<string, string> = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
};

/**
 * 受保护媒体端点（Phase 1 + Phase 2）：
 * - 所有者：web/thumb/original 均可（含回收站机位）；
 * - 共享成员（Phase 2）：仅未删除机位的 web/thumb；请求 original 返回 403；
 * - 无关用户 404；`Cache-Control: private, no-store`。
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

    const found = findPhotoAccess(db, user.id, photoId);
    if (!found) return c.json({ error: '媒体不存在' }, 404);
    const v = variant as MediaVariant;
    if (v === 'original' && found.access !== 'owner') {
      return c.json({ error: '共享机位不提供原图' }, 403);
    }

    const row = found.photo;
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
