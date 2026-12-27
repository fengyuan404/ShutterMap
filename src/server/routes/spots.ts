import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import {
  SpotCreateInput,
  SpotStatusInput,
  SpotUpdateInput,
  parseSpotsQuery,
} from '../../shared/api';
import type { SpotDTO } from '../../shared/api';
import { normalizeDirectionsDeg } from '../../shared/compass';
import { EXPLORE_TAG } from '../../shared/types';
import type { AppDeps, SpotListRow, SpotRow } from '../mappers';
import { normalizeSpotKind, normalizeVisitStatus, toSpotDTO } from '../mappers';
import { inBbox, spotMatchesQuery } from '../../shared/filter';
import { badRequest } from '../http';
import type { ApiEnv } from '../services/auth';
import { getTrashKeepPerUser } from '../services/auth';
import {
  findSpotAccess,
  findVisibleSpot,
  sharedGroupsForSpots,
} from '../services/access';
import { enforceTrashLimit, nextDeletedAt, purgeSpotById } from '../services/spotCleanup';

/** 标签上限（与契约 tags max(20) 一致）：转正自动标签满额时跳过，不挤掉用户标签 */
const MAX_TAGS = 20;

export function spotRoutes(deps: AppDeps) {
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
  const deletedListStmt = db.prepare(`
    SELECT s.*,
           (SELECT COUNT(*) FROM photos p WHERE p.spot_id = s.id) AS photo_count,
           cp.file_thumb AS cover_thumb
    FROM spots s
    LEFT JOIN photos cp ON cp.id = s.cover_photo_id
    WHERE s.owner_id = ? AND s.deleted_at IS NOT NULL
    ORDER BY s.deleted_at DESC
  `);
  const sharedListStmt = db.prepare(`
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
    WHERE s.deleted_at IS NULL AND s.owner_id != ?
    GROUP BY s.id
    ORDER BY s.created_at DESC
  `);
  const getStmt = db.prepare(`
    SELECT s.*,
           (SELECT COUNT(*) FROM photos p WHERE p.spot_id = s.id) AS photo_count,
           cp.file_thumb AS cover_thumb
    FROM spots s
    LEFT JOIN photos cp ON cp.id = s.cover_photo_id
    WHERE s.id = ? AND s.owner_id = ?
  `);
  const insertStmt = db.prepare(`
    INSERT INTO spots (id, owner_id, name, lat, lng, directions_deg, fov_length_m, visit_status, kind, is_explore, focal_min, focal_max, tags, notes, created_at, updated_at)
    VALUES (@id, @ownerId, @name, @lat, @lng, @directionsDeg, @fovLengthM, @visitStatus, @kind, @isExplore, @focalMin, @focalMax, @tags, @notes, @createdAt, @updatedAt)
  `);

  const extrasFor = (
    userId: string,
    username: string,
    spotId: string,
  ): { ownerUsername: string; access: 'owner'; sharedGroups: Array<{ id: string; name: string }> } => ({
    ownerUsername: username,
    access: 'owner',
    sharedGroups: sharedGroupsForSpots(db, userId, [spotId]).get(spotId) ?? [],
  });

  const applyQuery = (dtos: SpotDTO[], params: ReturnType<typeof parseSpotsQuery>): SpotDTO[] => {
    let result = dtos;
    if (params.bbox) {
      const bbox = params.bbox;
      result = result.filter((s) => inBbox(s.lat, s.lng, bbox));
    }
    if (
      params.q ||
      params.directionSectors?.length ||
      (params.focalMin != null && params.focalMax != null) ||
      params.focalBand ||
      params.visitStatuses?.length ||
      params.kinds?.length ||
      params.explore ||
      params.tags?.length
    ) {
      result = result.filter((s) => spotMatchesQuery(s, params));
    }
    return result;
  };

  // GET /api/spots —— 自己的数据（含回收站）+ 通过组共享给我的未删除机位（active 模式并集）
  app.get('/spots', (c) => {
    const user = c.get('user');
    const params = parseSpotsQuery(c.req.query());
    if (params.deleted) {
      const rows = deletedListStmt.all(user.id) as SpotListRow[];
      const groups = sharedGroupsForSpots(
        db,
        user.id,
        rows.map((r) => r.id),
      );
      const dtos = rows.map((r) =>
        toSpotDTO(r, {
          ownerUsername: user.username,
          access: 'owner',
          sharedGroups: groups.get(r.id) ?? [],
          visitStatus: normalizeVisitStatus(r.visit_status),
        }),
      );
      return c.json(applyQuery(dtos, params));
    }

    const ownRows = activeListStmt.all(user.id) as SpotListRow[];
    const sharedRows = sharedListStmt.all(user.id, user.id, user.id) as Array<
      SpotListRow & { owner_username: string; user_visit_status: string }
    >;
    const allIds = [...ownRows.map((r) => r.id), ...sharedRows.map((r) => r.id)];
    const groups = sharedGroupsForSpots(db, user.id, allIds);
    const ownDtos = ownRows.map((r) =>
      toSpotDTO(r, {
        ownerUsername: user.username,
        access: 'owner',
        sharedGroups: groups.get(r.id) ?? [],
        visitStatus: normalizeVisitStatus(r.visit_status),
      }),
    );
    const sharedDtos = sharedRows.map((r) =>
      toSpotDTO(r, {
        ownerUsername: r.owner_username,
        access: 'shared',
        sharedGroups: groups.get(r.id) ?? [],
        visitStatus: normalizeVisitStatus(r.user_visit_status),
      }),
    );
    const merged = [...ownDtos, ...sharedDtos].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    return c.json(applyQuery(merged, params));
  });

  // POST /api/spots —— 新机位自动归属当前用户（所有注册用户都可发布自己的机位）
  app.post('/spots', async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => null);
    const parsed = SpotCreateInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);
    const s = parsed.data;
    const now = new Date().toISOString();
    // 探索机位（§7.17）：仅机位可勾（区域强制 false）；探索态只能未去（服务端兜底，无视入参状态）
    const kind = s.kind ?? 'spot';
    const isExplore = kind === 'spot' && (s.isExplore ?? false);
    const spot: SpotRow = {
      id: nanoid(8),
      owner_id: user.id,
      name: s.name,
      lat: s.lat,
      lng: s.lng,
      // 多方位存 JSON（遗留列 direction_deg 不再写入）
      directions_deg: JSON.stringify(normalizeDirectionsDeg(s.directionsDeg ?? [])),
      fov_length_m: s.fovLengthM ?? null,
      visit_status: isExplore ? 'unvisited' : (s.visitStatus ?? 'unvisited'),
      // 区域标记（§7.16）：缺省落 'spot'（POST 语义——不传类型就是机位）
      kind,
      is_explore: isExplore ? 1 : 0,
      focal_min: s.focalMin ?? null,
      focal_max: s.focalMax ?? null,
      tags: JSON.stringify(s.tags ?? []),
      notes: s.notes ?? '',
      cover_photo_id: null,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    };
    insertStmt.run({
      id: spot.id,
      ownerId: user.id,
      name: spot.name,
      lat: spot.lat,
      lng: spot.lng,
      directionsDeg: spot.directions_deg,
      fovLengthM: spot.fov_length_m,
      visitStatus: spot.visit_status,
      kind: spot.kind,
      isExplore: spot.is_explore,
      focalMin: spot.focal_min,
      focalMax: spot.focal_max,
      tags: spot.tags,
      notes: spot.notes,
      createdAt: spot.created_at,
      updatedAt: spot.updated_at,
    });
    const dto = toSpotDTO(getStmt.get(spot.id, user.id) as SpotListRow, {
      ownerUsername: user.username,
      access: 'owner',
      sharedGroups: [],
    });
    return c.json(dto, 201);
  });

  // PATCH /api/spots/:id —— 仅所有者可编辑（共享成员 403；无关用户 404）
  app.patch('/spots/:id', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const existing = db
      .prepare('SELECT * FROM spots WHERE id = ? AND owner_id = ? AND deleted_at IS NULL')
      .get(id, user.id) as SpotRow | undefined;
    if (!existing) {
      const access = findSpotAccess(db, user.id, id);
      if (access?.access === 'shared') {
        return c.json({ error: '只有发布者可以修改该机位' }, 403);
      }
      return c.json({ error: '机位不存在' }, 404);
    }

    const body = await c.req.json().catch(() => null);
    const parsed = SpotUpdateInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);
    const patch = parsed.data;

    // 封面照片必须属于该机位
    if (patch.coverPhotoId != null) {
      const photo = db
        .prepare('SELECT spot_id FROM photos WHERE id = ?')
        .get(patch.coverPhotoId) as { spot_id: string } | undefined;
      if (!photo || photo.spot_id !== id) {
        return c.json({ error: '封面照片不存在或不属于该机位' }, 400);
      }
    }

    const sets: string[] = [];
    const args: Record<string, unknown> = {
      id,
      ownerId: user.id,
      updatedAt: new Date().toISOString(),
    };

    // 探索机位（§7.17）三条服务端约束（客户端只负责展示与确认，约束必须在这里兜底）：
    // ① 区域不支持探索（kind='area' 时强制清除）；② 探索态只能未去；
    // ③ 探索 → 正式机位（isExplore 显式 1→0）时自动合并标签「探索转入」（去重、满 20 跳过）。
    const existingIsExplore = existing.is_explore === 1;
    const nextKind = normalizeSpotKind(patch.kind ?? existing.kind);
    const nextIsExplore = nextKind === 'area' ? false : (patch.isExplore ?? existingIsExplore);
    if (nextIsExplore) {
      // 即使本次显式传 visited/shot 也强制回落未去
      patch.visitStatus = 'unvisited';
    }
    if (
      existingIsExplore &&
      !nextIsExplore &&
      nextKind === 'spot' &&
      patch.isExplore === false
    ) {
      const base = patch.tags ?? (JSON.parse(existing.tags) as string[]);
      if (!base.includes(EXPLORE_TAG) && base.length < MAX_TAGS) {
        patch.tags = [...base, EXPLORE_TAG];
      }
    }
    if (patch.isExplore !== undefined) {
      patch.isExplore = nextIsExplore;
    } else if (existingIsExplore && !nextIsExplore) {
      // 转区域时清除探索标记（区域不支持探索）
      patch.isExplore = false;
    }

    const map: Array<[keyof typeof patch, string, (v: unknown) => unknown]> = [
      ['name', 'name', (v) => v],
      ['lat', 'lat', (v) => v],
      ['lng', 'lng', (v) => v],
      [
        'directionsDeg',
        'directions_deg',
        (v) => JSON.stringify(normalizeDirectionsDeg((v as unknown[]) ?? [])),
      ],
      ['fovLengthM', 'fov_length_m', (v) => v],
      ['visitStatus', 'visit_status', (v) => v],
      ['kind', 'kind', (v) => v],
      ['isExplore', 'is_explore', (v) => (v ? 1 : 0)],
      ['focalMin', 'focal_min', (v) => v],
      ['focalMax', 'focal_max', (v) => v],
      ['tags', 'tags', (v) => JSON.stringify(v)],
      ['notes', 'notes', (v) => v],
      ['coverPhotoId', 'cover_photo_id', (v) => v],
    ];
    for (const [key, column, transform] of map) {
      if (key in patch) {
        sets.push(`${column} = @${key}`);
        args[key] = transform(patch[key]);
      }
    }
    if (sets.length > 0) {
      db.prepare(
        `UPDATE spots SET ${sets.join(', ')}, updated_at = @updatedAt WHERE id = @id AND owner_id = @ownerId`,
      ).run(args);
    }
    const dto = toSpotDTO(
      getStmt.get(id, user.id) as SpotListRow,
      extrasFor(user.id, user.username, id),
    );
    return c.json(dto);
  });

  // PATCH /api/spots/:id/status —— 当前可访问用户修改「自己的」拍摄状态（Phase 2）
  app.patch('/spots/:id/status', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const visible = findVisibleSpot(db, user.id, id);
    if (!visible) return c.json({ error: '机位不存在' }, 404);
    if (visible.row.deleted_at != null) {
      return c.json({ error: '回收站中的机位不可修改拍摄状态' }, 400);
    }
    const body = await c.req.json().catch(() => null);
    const parsed = SpotStatusInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);
    // 探索机位只能未去（与 PATCH 保持同一规则）
    const nextStatus =
      visible.row.kind === 'spot' && visible.row.is_explore === 1
        ? 'unvisited'
        : parsed.data.visitStatus;
    const now = new Date().toISOString();
    if (visible.access === 'owner') {
      db.prepare('UPDATE spots SET visit_status = ?, updated_at = ? WHERE id = ? AND owner_id = ?').run(
        nextStatus,
        now,
        id,
        user.id,
      );
    } else {
      db.prepare(
        `INSERT INTO spot_user_status (spot_id, user_id, visit_status, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(spot_id, user_id) DO UPDATE SET
           visit_status = excluded.visit_status,
           updated_at = excluded.updated_at`,
      ).run(id, user.id, nextStatus, now);
    }
    const reloaded = findVisibleSpot(db, user.id, id)!;
    const groups = sharedGroupsForSpots(db, user.id, [id]).get(id) ?? [];
    return c.json(
      toSpotDTO(reloaded.row, {
        ownerUsername: reloaded.ownerUsername,
        access: reloaded.access,
        sharedGroups: groups,
        visitStatus: reloaded.visitStatus,
      }),
    );
  });

  // DELETE /api/spots/:id —— 软删除（回收站）；仅所有者
  app.delete('/spots/:id', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const now = nextDeletedAt(db, user.id);
    const info = db
      .prepare(
        'UPDATE spots SET deleted_at = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL',
      )
      .run(now, now, id, user.id);
    if (info.changes === 0) {
      const access = findSpotAccess(db, user.id, id);
      if (access?.access === 'shared') {
        return c.json({ error: '只有发布者可以删除该机位' }, 403);
      }
      return c.json({ error: '机位不存在' }, 404);
    }
    await enforceTrashLimit(db, deps.mediaDir, user.id, getTrashKeepPerUser(deps));
    return c.body(null, 204);
  });

  // POST /api/spots/:id/restore —— 从回收站恢复（仅所有者）
  app.post('/spots/:id/restore', (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const info = db
      .prepare(
        'UPDATE spots SET deleted_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NOT NULL',
      )
      .run(new Date().toISOString(), id, user.id);
    if (info.changes === 0) {
      const access = findSpotAccess(db, user.id, id);
      if (access?.access === 'shared') {
        return c.json({ error: '只有发布者可以恢复该机位' }, 403);
      }
      return c.json({ error: '机位不在回收站中' }, 404);
    }
    return c.json(
      toSpotDTO(getStmt.get(id, user.id) as SpotListRow, extrasFor(user.id, user.username, id)),
    );
  });

  // POST /api/spots/:id/purge —— 彻底删除（仅所有者）：级联删照片记录 + 清三档文件
  app.post('/spots/:id/purge', async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const existing = db
      .prepare('SELECT id FROM spots WHERE id = ? AND owner_id = ?')
      .get(id, user.id);
    if (!existing) {
      const access = findSpotAccess(db, user.id, id);
      if (access?.access === 'shared') {
        return c.json({ error: '只有发布者可以彻底删除该机位' }, 403);
      }
      return c.json({ error: '机位不存在' }, 404);
    }
    await purgeSpotById(db, deps.mediaDir, id);
    return c.body(null, 204);
  });

  return app;
}
