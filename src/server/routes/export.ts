import { Hono } from 'hono';
import { parseExportQuery } from '../../shared/api';
import type { AppDeps, SpotListRow } from '../mappers';
import { toSpotDTO } from '../mappers';
import type { ApiEnv } from '../services/auth';
import { AMAP_DEFAULT_FOLDER, buildAmapXlsx } from '../services/amapExport';

/** GET /api/export —— 机位导出（§7.14）；仅当前用户自己的未删除机位（ADR 0001） */
export function exportRoutes(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono<ApiEnv>();

  const activeListStmt = db.prepare(`
    SELECT s.*,
           (SELECT COUNT(*) FROM photos p WHERE p.spot_id = s.id) AS photo_count,
           cp.file_thumb AS cover_thumb
    FROM spots s
    LEFT JOIN photos cp ON cp.id = s.cover_photo_id
    WHERE s.owner_id = ? AND s.deleted_at IS NULL
    ORDER BY s.created_at DESC
  `);

  app.get('/export', (c) => {
    const user = c.get('user');
    const params = parseExportQuery(c.req.query());
    if (!params) return c.json({ error: '不支持的导出格式' }, 400);

    let rows = activeListStmt.all(user.id) as SpotListRow[];
    if (params.ids?.length) {
      const want = new Set(params.ids);
      rows = rows.filter((r) => want.has(r.id));
    }
    if (rows.length === 0) return c.json({ error: '没有可导出的机位' }, 400);
    const spots = rows.map((r) =>
      toSpotDTO(r, { ownerUsername: user.username, access: 'owner' }),
    );

    if (params.format === 'amap') {
      const buf = buildAmapXlsx(spots, params.folder ?? AMAP_DEFAULT_FOLDER);
      const now = new Date();
      const p2 = (n: number) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}`;
      return c.body(new Uint8Array(buf), 200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        // ASCII 文件名（规避 Content-Disposition 编码问题，与备份命名同风格）
        'Content-Disposition': `attachment; filename="shuttermap-amap-${stamp}.xlsx"`,
      });
    }
    return c.json({ error: '不支持的导出格式' }, 400);
  });

  return app;
}
