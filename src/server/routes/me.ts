import { Hono } from 'hono';
import { stream } from 'hono/streaming';
import type { AppDeps } from '../mappers';
import type { ApiEnv } from '../services/auth';
import { buildUserBackup } from '../services/userBackup';
import { writeZipStream } from '../services/zipStream';
import {
  BackupImportError,
  MAX_IMPORT_ZIP_BYTES,
  importUserBackup,
} from '../services/userImport';

/** 当前用户级接口（Phase 1 导出；Phase 2 导入恢复） */
export function meRoutes(deps: AppDeps) {
  const app = new Hono<ApiEnv>();

  // GET /api/me/export —— 流式 ZIP 下载；服务器不保存归档（ADR 0002）
  app.get('/me/export', (c) => {
    const user = c.get('user');
    const now = new Date();
    const p2 = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}`;
    const bundle = buildUserBackup(deps, user.id, now);

    c.header('Content-Type', 'application/zip');
    c.header(
      'Content-Disposition',
      `attachment; filename="shuttermap-backup-${stamp}.zip"`,
    );
    c.header('Cache-Control', 'no-store');

    return stream(c, async (s) => {
      await writeZipStream(
        bundle.entries,
        async (chunk) => {
          if (s.aborted) throw new Error('客户端已断开');
          await s.write(chunk);
        },
        now,
      );
    });
  });

  // POST /api/me/import —— 上传备份 ZIP 恢复为当前用户的新机位/照片（不覆盖已有数据）
  app.post('/me/import', async (c) => {
    const contentLength = Number(c.req.header('content-length') ?? '0');
    if (Number.isFinite(contentLength) && contentLength > MAX_IMPORT_ZIP_BYTES + 1024 * 1024) {
      return c.json({ error: '备份文件过大（上限 200MB）' }, 413);
    }
    const body = await c.req.parseBody().catch(() => null);
    if (!body) return c.json({ error: '请求体不是合法的 multipart 表单' }, 400);
    const file = body['file'];
    if (!(file instanceof File)) return c.json({ error: '缺少文件字段 file' }, 400);
    if (file.size > MAX_IMPORT_ZIP_BYTES) {
      return c.json({ error: '备份文件过大（上限 200MB）' }, 413);
    }
    const buf = Buffer.from(await file.arrayBuffer());
    try {
      const result = await importUserBackup(deps, c.get('user').id, buf);
      return c.json(result);
    } catch (err) {
      if (err instanceof BackupImportError) return c.json({ error: err.message }, 400);
      throw err;
    }
  });

  return app;
}
