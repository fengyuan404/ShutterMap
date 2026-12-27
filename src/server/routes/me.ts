import { Hono } from 'hono';
import { stream } from 'hono/streaming';
import type { AppDeps } from '../mappers';
import type { ApiEnv } from '../services/auth';
import { buildUserBackup } from '../services/userBackup';
import { writeZipStream } from '../services/zipStream';

/** 当前用户级接口（Phase 1）：本地备份导出 */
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

  return app;
}
