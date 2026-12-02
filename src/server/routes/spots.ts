import { Hono } from 'hono';
import type { Context } from 'hono';
import type { ZodError } from 'zod';
import { nanoid } from 'nanoid';
import path from 'node:path';
import { unlink } from 'node:fs/promises';
import { SpotCreateInput, SpotUpdateInput, parseSpotsQuery } from '../../shared/api';
import { normalizeDirectionsDeg } from '../../shared/compass';
import { EXPLORE_TAG } from '../../shared/types';
import type { AppDeps, SpotListRow, SpotRow } from '../mappers';
import { normalizeSpotKind, normalizeVisitStatus, toSpotDTO } from '../mappers';
import { inBbox, spotMatchesQuery } from '../../shared/filter';

/** 标签上限（与契约 tags max(20) 一致）：转正自动标签满额时跳过，不挤掉用户标签 */
const MAX_TAGS = 20;

/** zod 校验失败 → 400 { error: 首条错误信息 }（§6.3） */
export function badRequest(c: Context, error: ZodError): Response {
  const first = error.issues[0];
  const where = first?.path?.length ? `${first.path.join('.')}: ` : '';
  return c.json({ error: `入参校验失败——${where}${first?.message ?? '未知错误'}` }, 400);
}

export function spotRoutes(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono();

  const activeListStmt = db.prepare(`
    SELECT s.*,
           (SELECT COUNT(*) FROM photos p WHERE p.spot_id = s.id) AS photo_count,
           cp.file_thumb AS cover_thumb
    FROM spots s
    LEFT JOIN photos cp ON cp.id = s.cover_photo_id
    WHERE s.deleted_at IS NULL
    ORDER BY s.created_at DESC
  `);
  const deletedListStmt = db.prepare(`
    SELECT s.*,
           (SELECT COUNT(*) FROM photos p WHERE p.spot_id = s.id) AS photo_count,
           cp.file_thumb AS cover_thumb
    FROM spots s
    LEFT JOIN photos cp ON cp.id = s.cover_photo_id
    WHERE s.deleted_at IS NOT NULL
    ORDER BY s.deleted_at DESC
  `);
  const getStmt = db.prepare(`
    SELECT s.*,
           (SELECT COUNT(*) FROM photos p WHERE p.spot_id = s.id) AS photo_count,
           cp.file_thumb AS cover_thumb
    FROM spots s
    LEFT JOIN photos cp ON cp.id = s.cover_photo_id
    WHERE s.id = ?
  `);
  const insertStmt = db.prepare(`
    INSERT INTO spots (id, name, lat, lng, directions_deg, fov_length_m, visit_status, kind, is_explore, focal_min, focal_max, tags, notes, created_at, updated_at)
    VALUES (@id, @name, @lat, @lng, @directionsDeg, @fovLengthM, @visitStatus, @kind, @isExplore, @focalMin, @focalMax, @tags, @notes, @createdAt, @updatedAt)
  `);
  const spotPhotosStmt = db.prepare(
    'SELECT id, file_original, file_web, file_thumb FROM photos WHERE spot_id = ?',
  );

  // GET /api/spots —— 全量 + 服务端筛选（§4：个人量级内存过滤，为 V2 留后路）
  // deleted=1 → 回收站集合（已软删除），默认只返回未删除
  app.get('/spots', (c) => {
    const params = parseSpotsQuery(c.req.query());
    let rows = (params.deleted ? deletedListStmt : activeListStmt).all() as SpotListRow[];
    if (params.bbox) {
      const bbox = params.bbox;
      rows = rows.filter((r) => inBbox(r.lat, r.lng, bbox));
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
      rows = rows.filter((r) =>
        spotMatchesQuery(
          {
            name: r.name,
            notes: r.notes,
            tags: JSON.parse(r.tags) as string[],
            kind: normalizeSpotKind(r.kind),
            isExplore: r.is_explore === 1,
            directionsDeg: JSON.parse(r.directions_deg) as number[],
            focalMin: r.focal_min,
            focalMax: r.focal_max,
            visitStatus: normalizeVisitStatus(r.visit_status),
          },
          params,
        ),
      );
    }
    return c.json(rows.map(toSpotDTO));
  });

  // POST /api/spots
  app.post('/spots', async (c) => {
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
    return c.json(toSpotDTO(getStmt.get(spot.id) as SpotListRow), 201);
  });

  // PATCH /api/spots/:id（仅未删除机位可编辑）
  app.patch('/spots/:id', async (c) => {
    const id = c.req.param('id');
    const existing = db
      .prepare('SELECT * FROM spots WHERE id = ? AND deleted_at IS NULL')
      .get(id) as SpotRow | undefined;
    if (!existing) return c.json({ error: '机位不存在' }, 404);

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
    const args: Record<string, unknown> = { id, updatedAt: new Date().toISOString() };

    // 探索机位（§7.17）三条服务端约束（客户端只负责展示与确认，约束必须在这里兜底）：
    // ① 区域不支持探索（kind='area' 时强制清除）；② 探索态只能未去；
    // ③ 探索 → 正式机位（isExplore 显式 1→0）时自动合并标签「探索转入」（去重、满 20 跳过）。
    const existingIsExplore = existing.is_explore === 1;
    const nextKind = normalizeSpotKind(patch.kind ?? existing.kind);
    const nextIsExplore =
      nextKind === 'area' ? false : (patch.isExplore ?? existingIsExplore);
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
      ['directionsDeg', 'directions_deg', (v) => JSON.stringify(normalizeDirectionsDeg((v as unknown[]) ?? []))],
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
      db.prepare(`UPDATE spots SET ${sets.join(', ')}, updated_at = @updatedAt WHERE id = @id`).run(args);
    }
    return c.json(toSpotDTO(getStmt.get(id) as SpotListRow));
  });

  // DELETE /api/spots/:id —— 软删除（回收站）；照片记录与文件原样保留，可恢复
  app.delete('/spots/:id', (c) => {
    const id = c.req.param('id');
    const info = db
      .prepare('UPDATE spots SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL')
      .run(new Date().toISOString(), new Date().toISOString(), id);
    if (info.changes === 0) return c.json({ error: '机位不存在' }, 404);
    return c.body(null, 204);
  });

  // POST /api/spots/:id/restore —— 从回收站恢复
  app.post('/spots/:id/restore', (c) => {
    const id = c.req.param('id');
    const info = db
      .prepare('UPDATE spots SET deleted_at = NULL, updated_at = ? WHERE id = ? AND deleted_at IS NOT NULL')
      .run(new Date().toISOString(), id);
    if (info.changes === 0) return c.json({ error: '机位不在回收站中' }, 404);
    return c.json(toSpotDTO(getStmt.get(id) as SpotListRow));
  });

  // POST /api/spots/:id/purge —— 彻底删除：级联删照片记录 + 清三档文件，不可恢复
  app.post('/spots/:id/purge', async (c) => {
    const id = c.req.param('id');
    const existing = db.prepare('SELECT id FROM spots WHERE id = ?').get(id);
    if (!existing) return c.json({ error: '机位不存在' }, 404);

    const photos = spotPhotosStmt.all(id) as Array<{
      id: string;
      file_original: string | null;
      file_web: string;
      file_thumb: string;
    }>;
    const removeFiles = (rel: string | null): Promise<void> => {
      if (!rel) return Promise.resolve();
      return unlink(path.join(deps.mediaDir, rel)).catch(() => {});
    };
    // 必须 await：否则 204 会在 unlink 完成前返回，调用方/测试可能看到残留文件
    const removals: Promise<void>[] = [];
    for (const p of photos) {
      removals.push(removeFiles(p.file_original));
      removals.push(removeFiles(`web/${p.file_web}`));
      removals.push(removeFiles(`thumbs/${p.file_thumb}`));
    }
    db.prepare('DELETE FROM spots WHERE id = ?').run(id);
    await Promise.all(removals);
    return c.body(null, 204);
  });

  return app;
}
