import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { randomBytes } from 'node:crypto';
import {
  GroupCreateInput,
  GroupMemberRoleInput,
  GroupUpdateInput,
  InviteCreateInput,
  InviteRedeemInput,
} from '../../shared/api';
import type { GroupDetailDTO, GroupDTO, GroupInviteDTO, GroupMemberDTO } from '../../shared/api';
import type { GroupRole } from '../../shared/types';
import type { AppDeps } from '../mappers';
import { badRequest } from '../http';
import type { ApiEnv } from '../services/auth';
import {
  findGroup,
  getGroupRole,
  listGroupMembers,
  toGroupDTO,
} from '../services/groups';

const DEFAULT_INVITE_DAYS = 7;

/** 组与邀请码接口（Phase 2，ADR 0005）：每个成员都可分享自己的机位到组，owner/admin 管理组务 */
export function groupRoutes(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono<ApiEnv>();

  /** 读取当前用户与组的关系；不存在/非成员返回 null（路由统一 404 隐藏组存在性） */
  const membership = (groupId: string, userId: string) => {
    const group = findGroup(db, groupId);
    if (!group) return null;
    const role = getGroupRole(db, groupId, userId);
    if (!role) return null;
    return { group, role };
  };

  // GET /api/groups —— 我加入的组
  app.get('/groups', (c) => {
    const user = c.get('user');
    const rows = db
      .prepare(
        `SELECT g.*, gm.role AS my_role
         FROM spot_groups g
         JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
         ORDER BY g.created_at DESC, g.id DESC`,
      )
      .all(user.id) as Array<{
      id: string;
      name: string;
      description: string;
      owner_id: string;
      created_at: string;
      updated_at: string;
      my_role: string;
    }>;
    const groups = rows.map((r) =>
      toGroupDTO(
        db,
        {
          id: r.id,
          name: r.name,
          description: r.description,
          owner_id: r.owner_id,
          created_at: r.created_at,
          updated_at: r.updated_at,
        },
        (r.my_role === 'owner' || r.my_role === 'admin' ? r.my_role : 'member') as GroupRole,
      ),
    );
    return c.json(groups);
  });

  // POST /api/groups —— 建组（创建者自动成为 owner 成员）
  app.post('/groups', async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => null);
    const parsed = GroupCreateInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);
    const id = nanoid(8);
    const now = new Date().toISOString();
    const name = parsed.data.name.trim();
    const description = parsed.data.description.trim();
    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO spot_groups (id, name, description, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, name, description, user.id, now, now);
      db.prepare(
        `INSERT INTO group_members (group_id, user_id, role, joined_at)
         VALUES (?, ?, 'owner', ?)`,
      ).run(id, user.id, now);
    });
    tx();
    const group = findGroup(db, id)!;
    return c.json(toGroupDTO(db, group, 'owner'), 201);
  });

  // GET /api/groups/:id —— 组详情 + 成员列表（仅成员）
  app.get('/groups/:id', (c) => {
    const user = c.get('user');
    const m = membership(c.req.param('id'), user.id);
    if (!m) return c.json({ error: '组不存在' }, 404);
    const detail: GroupDetailDTO = {
      group: toGroupDTO(db, m.group, m.role),
      members: listGroupMembers(db, m.group.id),
    };
    return c.json(detail);
  });

  // PATCH /api/groups/:id —— owner/admin 改名称/简介
  app.patch('/groups/:id', async (c) => {
    const user = c.get('user');
    const m = membership(c.req.param('id'), user.id);
    if (!m) return c.json({ error: '组不存在' }, 404);
    if (m.role === 'member') return c.json({ error: '只有群主或管理员可以修改群组信息' }, 403);
    const body = await c.req.json().catch(() => null);
    const parsed = GroupUpdateInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);
    const sets: string[] = [];
    const args: Record<string, unknown> = { id: m.group.id, now: new Date().toISOString() };
    if (parsed.data.name !== undefined) {
      sets.push('name = @name');
      args.name = parsed.data.name.trim();
    }
    if (parsed.data.description !== undefined) {
      sets.push('description = @description');
      args.description = parsed.data.description.trim();
    }
    if (sets.length > 0) {
      db.prepare(`UPDATE spot_groups SET ${sets.join(', ')}, updated_at = @now WHERE id = @id`).run(
        args,
      );
    }
    const updated = findGroup(db, m.group.id)!;
    return c.json(toGroupDTO(db, updated, m.role));
  });

  // DELETE /api/groups/:id —— 仅 owner；级联删除成员/邀请/分享
  app.delete('/groups/:id', (c) => {
    const user = c.get('user');
    const m = membership(c.req.param('id'), user.id);
    if (!m) return c.json({ error: '组不存在' }, 404);
    if (m.role !== 'owner') return c.json({ error: '只有群主可以删除群组' }, 403);
    db.prepare('DELETE FROM spot_groups WHERE id = ?').run(m.group.id);
    return c.body(null, 204);
  });

  // DELETE /api/groups/:id/members/:userId —— owner/admin 移除成员；被移除者分享到本组的机位同时取消
  app.delete('/groups/:id/members/:userId', (c) => {
    const user = c.get('user');
    const groupId = c.req.param('id');
    const targetId = c.req.param('userId');
    const m = membership(groupId, user.id);
    if (!m) return c.json({ error: '组不存在' }, 404);
    if (m.role === 'member') return c.json({ error: '只有群主或管理员可以移除成员' }, 403);
    const target = getGroupRole(db, groupId, targetId);
    if (!target) return c.json({ error: '成员不存在' }, 404);
    if (target === 'owner') return c.json({ error: '不能移除群主' }, 403);
    if (m.role === 'admin' && target === 'admin') {
      return c.json({ error: '管理员不能移除其他管理员' }, 403);
    }
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(
        groupId,
        targetId,
      );
      db.prepare('DELETE FROM spot_shares WHERE group_id = ? AND shared_by = ?').run(
        groupId,
        targetId,
      );
    });
    tx();
    return c.body(null, 204);
  });

  // PATCH /api/groups/:id/members/:userId —— 仅 owner 调整 admin/member 角色
  app.patch('/groups/:id/members/:userId', async (c) => {
    const user = c.get('user');
    const groupId = c.req.param('id');
    const targetId = c.req.param('userId');
    const m = membership(groupId, user.id);
    if (!m) return c.json({ error: '组不存在' }, 404);
    if (m.role !== 'owner') return c.json({ error: '只有群主可以调整成员角色' }, 403);
    const target = getGroupRole(db, groupId, targetId);
    if (!target) return c.json({ error: '成员不存在' }, 404);
    if (target === 'owner') return c.json({ error: '不能修改群主角色' }, 403);
    const body = await c.req.json().catch(() => null);
    const parsed = GroupMemberRoleInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);
    db.prepare('UPDATE group_members SET role = ? WHERE group_id = ? AND user_id = ?').run(
      parsed.data.role,
      groupId,
      targetId,
    );
    const member = listGroupMembers(db, groupId).find((x) => x.userId === targetId)!;
    const dto: GroupMemberDTO = member;
    return c.json(dto);
  });

  // POST /api/groups/:id/leave —— 普通成员/管理员退组；owner 需删除群组
  app.post('/groups/:id/leave', (c) => {
    const user = c.get('user');
    const groupId = c.req.param('id');
    const m = membership(groupId, user.id);
    if (!m) return c.json({ error: '组不存在' }, 404);
    if (m.role === 'owner') {
      return c.json({ error: '群主不能退出群组，请删除群组' }, 400);
    }
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(
        groupId,
        user.id,
      );
      db.prepare('DELETE FROM spot_shares WHERE group_id = ? AND shared_by = ?').run(
        groupId,
        user.id,
      );
    });
    tx();
    return c.body(null, 204);
  });

  // POST /api/groups/:id/invites —— owner/admin 生成邀请码（默认 7 天有效，可不限次数）
  app.post('/groups/:id/invites', async (c) => {
    const user = c.get('user');
    const groupId = c.req.param('id');
    const m = membership(groupId, user.id);
    if (!m) return c.json({ error: '组不存在' }, 404);
    if (m.role === 'member') return c.json({ error: '只有群主或管理员可以生成邀请码' }, 403);
    const rawBody = await c.req.json().catch(() => ({}));
    const parsed = InviteCreateInput.safeParse(rawBody ?? {});
    if (!parsed.success) return badRequest(c, parsed.error);
    const days = parsed.data.expiresInDays ?? DEFAULT_INVITE_DAYS;
    const maxUses = parsed.data.maxUses ?? null;
    const code = randomBytes(8).toString('base64url');
    const now = new Date();
    const createdAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
    db.prepare(
      `INSERT INTO group_invites (code, group_id, created_by, expires_at, max_uses, used_count, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
    ).run(code, groupId, user.id, expiresAt, maxUses, createdAt);
    const dto: GroupInviteDTO = {
      code,
      groupId,
      expiresAt,
      maxUses,
      usedCount: 0,
      createdAt,
    };
    return c.json(dto, 201);
  });

  // POST /api/invites/redeem —— 使用邀请码加入组（成为 member）
  app.post('/invites/redeem', async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => null);
    const parsed = InviteRedeemInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);
    const code = parsed.data.code.trim();
    const invite = db
      .prepare('SELECT * FROM group_invites WHERE code = ?')
      .get(code) as
      | {
          code: string;
          group_id: string;
          expires_at: string | null;
          max_uses: number | null;
          used_count: number;
        }
      | undefined;
    if (!invite) return c.json({ error: '邀请码不存在或已失效' }, 404);
    if (invite.expires_at && new Date(invite.expires_at).getTime() <= Date.now()) {
      return c.json({ error: '邀请码已过期' }, 400);
    }
    if (invite.max_uses != null && invite.used_count >= invite.max_uses) {
      return c.json({ error: '邀请码使用次数已用完' }, 400);
    }
    const group = findGroup(db, invite.group_id);
    if (!group) return c.json({ error: '邀请码对应的群组不存在' }, 404);
    if (getGroupRole(db, invite.group_id, user.id)) {
      return c.json({ error: '你已经在该群组中' }, 409);
    }
    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)`,
      ).run(invite.group_id, user.id, new Date().toISOString());
      db.prepare('UPDATE group_invites SET used_count = used_count + 1 WHERE code = ?').run(code);
    });
    tx();
    const dto: GroupDTO = toGroupDTO(db, group, 'member');
    return c.json(dto);
  });

  return app;
}
