/** 组服务（Phase 2）：组/成员行映射与角色查询 */
import type { Database } from 'better-sqlite3';
import type { GroupDTO, GroupMemberDTO } from '../../shared/api';
import type { GroupRole } from '../../shared/types';

export interface GroupRow {
  id: string;
  name: string;
  description: string;
  owner_id: string;
  created_at: string;
  updated_at: string;
}

export function findGroup(db: Database, groupId: string): GroupRow | undefined {
  return db.prepare('SELECT * FROM spot_groups WHERE id = ?').get(groupId) as
    | GroupRow
    | undefined;
}

export function getGroupRole(db: Database, groupId: string, userId: string): GroupRole | null {
  const row = db
    .prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, userId) as { role: string } | undefined;
  if (!row) return null;
  return row.role === 'owner' || row.role === 'admin' || row.role === 'member'
    ? row.role
    : 'member';
}

export function getGroupMemberCount(db: Database, groupId: string): number {
  return (
    db.prepare('SELECT COUNT(*) AS n FROM group_members WHERE group_id = ?').get(groupId) as {
      n: number;
    }
  ).n;
}

export function toGroupDTO(db: Database, row: GroupRow, myRole: GroupRole): GroupDTO {
  const owner = db
    .prepare('SELECT username FROM users WHERE id = ?')
    .get(row.owner_id) as { username: string } | undefined;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    ownerId: row.owner_id,
    ownerName: owner?.username ?? '',
    myRole,
    memberCount: getGroupMemberCount(db, row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listGroupMembers(db: Database, groupId: string): GroupMemberDTO[] {
  const rows = db
    .prepare(
      `SELECT gm.user_id, u.username, gm.role, gm.joined_at
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY CASE gm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
                gm.joined_at ASC, u.username COLLATE NOCASE`,
    )
    .all(groupId) as Array<{ user_id: string; username: string; role: string; joined_at: string }>;
  return rows.map((r) => ({
    userId: r.user_id,
    username: r.username,
    role: (r.role === 'owner' || r.role === 'admin' ? r.role : 'member') as GroupRole,
    joinedAt: r.joined_at,
  }));
}
