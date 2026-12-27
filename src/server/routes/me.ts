import { Hono } from 'hono';
import { stream } from 'hono/streaming';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AppDeps } from '../mappers';
import type { ApiEnv } from '../services/auth';
import { buildUserBackup } from '../services/userBackup';
import { writeZipStream } from '../services/zipStream';
import { BackupImportError, importUserBackup } from '../services/userImport';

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

  // POST /api/me/import —— 请求体直接为备份 ZIP 二进制流（application/zip）：
  // 流式写入临时文件（不占内存、不设整个 ZIP 大小上限），解析导入完成后立即删除临时文件；
  // 不长期保存任何备份数据。恢复为当前用户的新机位/照片（不覆盖已有）。
  app.post('/me/import', async (c) => {
    const body = c.req.raw.body;
    if (!body) return c.json({ error: '请求体为空：请直接上传备份 ZIP 文件' }, 400);

    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'shuttermap-import-'));
    const zipPath = path.join(tmpDir, 'backup.zip');
    try {
      const source = Readable.fromWeb(
        body as unknown as import('node:stream/web').ReadableStream<Uint8Array>,
      );
      await pipeline(source, createWriteStream(zipPath));
      const result = await importUserBackup(deps, c.get('user').id, zipPath);
      return c.json(result);
    } catch (err) {
      if (err instanceof BackupImportError) return c.json({ error: err.message }, 400);
      throw err;
    } finally {
      await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  return app;
}
