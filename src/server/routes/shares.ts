import { Hono } from 'hono';
import { SpotShareInput } from '../../shared/api';
import type { SpotShareDTO } from '../../shared/api';
import type { AppDeps } from '../mappers';
import { badRequest } from '../http';
import type { ApiEnv } from '../services/auth';
import { findSpotAccess } from '../services/access';
import { findGroup, getGroupRole } from '../services/groups';

/** 机位分享接口（Phase 2）：所有者把自己的机位分享到自己所在的组；组 owner/admin 可移除本组分享 */
export function shareRoutes(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono<ApiEnv>();

  const shareRows = (spotId: string): SpotShareDTO[] =>
    (
      db
        .prepare(
          `SELECT sh.group_id, g.name AS group_name, sh.created_at
           FROM spot_shares sh
           JOIN spot_groups g ON g.id = sh.group_id
           WHERE sh.spot_id = ?
           ORDER BY sh.created_at ASC, g.name COLLATE NOCASE`,
        )
        .all(spotId) as Array<{ group_id: string; group_name: string; created_at: string }>
    ).map((r) => ({ groupId: r.group_id, groupName: r.group_name, createdAt: r.created_at }));

  // GET /api/spots/:id/shares —— 仅所有者可查看分享设置
  app.get('/spots/:id/shares', (c) => {
    const user = c.get('user');
    const spotId = c.req.param('id');
    const access = findSpotAccess(db, user.id, spotId);
    if (!access) return c.json({ error: '机位不存在' }, 404);
    if (access.access !== 'owner') {
      return c.json({ error: '只有发布者可以查看分享设置' }, 403);
    }
    return c.json(shareRows(spotId));
  });

  // POST /api/spots/:id/shares —— 所有者分享自己的未删除机位到自己所在的组
  app.post('/spots/:id/shares', async (c) => {
    const user = c.get('user');
    const spotId = c.req.param('id');
    const access = findSpotAccess(db, user.id, spotId);
    if (!access) return c.json({ error: '机位不存在' }, 404);
    if (access.access !== 'owner') return c.json({ error: '只有发布者可以分享该机位' }, 403);
    if (access.deletedAt != null) {
      return c.json({ error: '回收站中的机位不能分享到组' }, 400);
    }

    const body = await c.req.json().catch(() => null);
    const parsed = SpotShareInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);
    const groupId = parsed.data.groupId;
    const group = findGroup(db, groupId);
    if (!group) return c.json({ error: '群组不存在' }, 404);
    if (!getGroupRole(db, groupId, user.id)) {
      return c.json({ error: '只能分享到自己所在的群组' }, 403);
    }

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT OR IGNORE INTO spot_shares (spot_id, group_id, shared_by, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(spotId, groupId, user.id, now);
    const createdAt =
      (
        db
          .prepare('SELECT created_at FROM spot_shares WHERE spot_id = ? AND group_id = ?')
          .get(spotId, groupId) as { created_at: string }
      ).created_at ?? now;
    const dto: SpotShareDTO = { groupId, groupName: group.name, createdAt };
    return c.json(dto, info.changes > 0 ? 201 : 200);
  });

  // DELETE /api/spots/:id/shares/:groupId —— 所有者取消分享，或组 owner/admin 从本组移除分享
  app.delete('/spots/:id/shares/:groupId', (c) => {
    const user = c.get('user');
    const spotId = c.req.param('id');
    const groupId = c.req.param('groupId');
    const access = findSpotAccess(db, user.id, spotId);
    if (!access) return c.json({ error: '机位不存在' }, 404);

    let allowed = false;
    if (access.access === 'owner') {
      allowed = true;
    } else {
      const role = getGroupRole(db, groupId, user.id);
      if (role === 'owner' || role === 'admin') allowed = true;
    }
    if (!allowed) return c.json({ error: '无权移除该分享' }, 403);

    const share = db
      .prepare('SELECT spot_id FROM spot_shares WHERE spot_id = ? AND group_id = ?')
      .get(spotId, groupId);
    if (!share) return c.json({ error: '分享记录不存在' }, 404);
    db.prepare('DELETE FROM spot_shares WHERE spot_id = ? AND group_id = ?').run(spotId, groupId);
    return c.body(null, 204);
  });

  return app;
}
