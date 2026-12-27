/**
 * 机位/照片访问权限（Phase 2，ADR 0005）：
 * - owner：自己的机位（含回收站），可读写/管理；
 * - shared：通过组共享可见的他人未删除机位（只读 + 可改自己的拍摄状态）；
 * - 无关用户：null（统一 404）。
 */
import type { Database } from 'better-sqlite3';
import type { SpotAccess, VisitStatus } from '../../shared/types';
import type { PhotoRow, SpotListRow } from '../mappers';
import { normalizeVisitStatus } from '../mappers';

export interface SpotAccessInfo {
  access: SpotAccess;
  ownerId: string;
  deletedAt: string | null;
}

export function findSpotAccess(db: Database, userId: string, spotId: string): SpotAccessInfo | null {
  const row = db
    .prepare(
      `SELECT s.owner_id, s.deleted_at,
              EXISTS(
                SELECT 1 FROM spot_shares sh
                JOIN group_members gm ON gm.group_id = sh.group_id
                WHERE sh.spot_id = s.id AND gm.user_id = ?
              ) AS shared
       FROM spots s WHERE s.id = ?`,
    )
    .get(userId, spotId) as
    | { owner_id: string | null; deleted_at: string | null; shared: number }
    | undefined;
  if (!row) return null;
  if (row.owner_id === userId) {
    return { access: 'owner', ownerId: userId, deletedAt: row.deleted_at };
  }
  if (row.shared === 1 && row.deleted_at == null && row.owner_id != null) {
    return { access: 'shared', ownerId: row.owner_id, deletedAt: null };
  }
  return null;
}

export interface VisibleSpot {
  row: SpotListRow;
  access: SpotAccess;
  ownerUsername: string;
  visitStatus: VisitStatus;
}

const OWN_SPOT_SQL = `
  SELECT s.*,
         (SELECT COUNT(*) FROM photos p WHERE p.spot_id = s.id) AS photo_count,
         cp.file_thumb AS cover_thumb,
         u.username AS owner_username
  FROM spots s
  JOIN users u ON u.id = s.owner_id
  LEFT JOIN photos cp ON cp.id = s.cover_photo_id
  WHERE s.id = ? AND s.owner_id = ?
`;

const SHARED_SPOT_SQL = `
  SELECT s.*,
         (SELECT COUNT(*) FROM photos p WHERE p.spot_id = s.id) AS photo_count,
         cp.file_thumb AS cover_thumb,
         u.username AS owner_username,
         COALESCE(us.visit_status, 'unvisited') AS user_visit_status
  FROM spots s
  JOIN users u ON u.id = s.owner_id
  JOIN spot_shares sh ON sh.spot_id = s.id
  JOIN group_members gm ON gm.group_id = sh.group_id AND gm.user_id = ?
  LEFT JOIN photos cp ON cp.id = s.cover_photo_id
  LEFT JOIN spot_user_status us ON us.spot_id = s.id AND us.user_id = ?
  WHERE s.id = ? AND s.owner_id != ? AND s.deleted_at IS NULL
  LIMIT 1
`;

/** 查询当前用户可见的单条机位（自己的任何状态，或共享的未删除机位） */
export function findVisibleSpot(
  db: Database,
  userId: string,
  spotId: string,
): VisibleSpot | null {
  const own = db.prepare(OWN_SPOT_SQL).get(spotId, userId) as
    | (SpotListRow & { owner_username: string })
    | undefined;
  if (own) {
    return {
      row: own,
      access: 'owner',
      ownerUsername: own.owner_username,
      visitStatus: normalizeVisitStatus(own.visit_status),
    };
  }
  const shared = db.prepare(SHARED_SPOT_SQL).get(userId, userId, spotId, userId) as
    | (SpotListRow & { owner_username: string; user_visit_status: string })
    | undefined;
  if (shared) {
    return {
      row: shared,
      access: 'shared',
      ownerUsername: shared.owner_username,
      visitStatus: normalizeVisitStatus(shared.user_visit_status),
    };
  }
  return null;
}

export interface PhotoAccessInfo {
  photo: PhotoRow;
  access: SpotAccess;
  ownerId: string;
  spotDeletedAt: string | null;
}

/** 照片访问权限：owner（含回收站）或 shared（仅未删除机位的共享成员） */
export function findPhotoAccess(
  db: Database,
  userId: string,
  photoId: string,
): PhotoAccessInfo | null {
  const row = db
    .prepare(
      `SELECT p.*, s.owner_id AS spot_owner_id, s.deleted_at AS spot_deleted_at,
              EXISTS(
                SELECT 1 FROM spot_shares sh
                JOIN group_members gm ON gm.group_id = sh.group_id
                WHERE sh.spot_id = s.id AND gm.user_id = ?
              ) AS shared
       FROM photos p
       JOIN spots s ON s.id = p.spot_id
       WHERE p.id = ?`,
    )
    .get(userId, photoId) as
    | (PhotoRow & {
        spot_owner_id: string | null;
        spot_deleted_at: string | null;
        shared: number;
      })
    | undefined;
  if (!row) return null;
  const { spot_owner_id, spot_deleted_at, shared, ...photo } = row;
  if (spot_owner_id === userId) {
    return { photo, access: 'owner', ownerId: userId, spotDeletedAt: spot_deleted_at };
  }
  if (shared === 1 && spot_deleted_at == null && spot_owner_id != null) {
    return { photo, access: 'shared', ownerId: spot_owner_id, spotDeletedAt: null };
  }
  return null;
}

/** 取得一组机位对当前用户可见的共享来源组（自己所在组 ∩ 机位分享到的组） */
export function sharedGroupsForSpots(
  db: Database,
  userId: string,
  spotIds: readonly string[],
): Map<string, Array<{ id: string; name: string }>> {
  const result = new Map<string, Array<{ id: string; name: string }>>();
  if (spotIds.length === 0) return result;
  const placeholders = spotIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT sh.spot_id, g.id, g.name
       FROM spot_shares sh
       JOIN spot_groups g ON g.id = sh.group_id
       JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
       WHERE sh.spot_id IN (${placeholders})
       ORDER BY g.name COLLATE NOCASE, g.id`,
    )
    .all(userId, ...spotIds) as Array<{ spot_id: string; id: string; name: string }>;
  for (const r of rows) {
    const list = result.get(r.spot_id) ?? [];
    list.push({ id: r.id, name: r.name });
    result.set(r.spot_id, list);
  }
  return result;
}
