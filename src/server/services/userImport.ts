/**
 * 本地备份导入（Phase 2）：解析 Phase 1 `GET /api/me/export` 生成的 ZIP，恢复为当前用户的
 * 新机位/照片（不覆盖已有数据、不导入回收站/组分享）。原图原始字节原样落盘；web/thumb 重生成。
 */
import { z } from 'zod';
import path from 'node:path';
import { unlink } from 'node:fs/promises';
import { nanoid } from 'nanoid';
import { BACKUP_FORMAT, BACKUP_SCHEMA_VERSION } from '../../shared/backup';
import { SPOT_KINDS, VISIT_STATUSES } from '../../shared/types';
import { normalizeDirectionsDeg } from '../../shared/compass';
import { MAX_FOV_LENGTH_M, MIN_FOV_LENGTH_M } from '../../shared/fov';
import type { AppDeps } from '../mappers';
import { readZip } from './zip';
import { storeImportedPhoto, UnsupportedImageError } from './images';

export const MAX_IMPORT_ZIP_BYTES = 200 * 1024 * 1024;
const MAX_IMPORT_ENTRIES = 5000;
const MAX_IMPORT_ENTRY_BYTES = 100 * 1024 * 1024;
const MAX_IMPORT_TOTAL_UNCOMPRESSED_BYTES = 500 * 1024 * 1024;

export class BackupImportError extends Error {}

export interface ImportOutcome {
  imported: { spots: number; photos: number };
  warnings: string[];
}

const ManifestSchema = z
  .object({
    format: z.literal(BACKUP_FORMAT),
    schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
    exportedAt: z.string().optional(),
    appVersion: z.string().optional(),
    photos: z.array(z.unknown()).default([]),
    warnings: z.array(z.string()).optional(),
  })
  .passthrough();

const SpotSchema = z.object({
  id: z.string().min(1),
  name: z.string().max(120).default(''),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  directionsDeg: z.array(z.number().int().min(0).max(359)).max(8).optional(),
  fovLengthM: z.number().int().min(MIN_FOV_LENGTH_M).max(MAX_FOV_LENGTH_M).nullable().optional(),
  visitStatus: z.enum(VISIT_STATUSES).optional(),
  kind: z.enum(SPOT_KINDS).optional(),
  isExplore: z.boolean().optional(),
  focalMin: z.number().int().min(1).max(2000).nullable().optional(),
  focalMax: z.number().int().min(1).max(2000).nullable().optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  notes: z.string().max(5000).optional(),
  coverPhotoId: z.string().nullable().optional(),
  createdAt: z.string().optional(),
});

const PhotoSchema = z.object({
  id: z.string().min(1),
  spotId: z.string().min(1),
  caption: z.string().max(300).default(''),
  originalZipPath: z.string().nullable().optional(),
  webZipPath: z.string().min(1),
  width: z.number().nullable().optional(),
  height: z.number().nullable().optional(),
  takenAt: z.string().nullable().optional(),
  exif: z.record(z.unknown()).default({}),
  createdAt: z.string().optional(),
});

const SpotsFileSchema = z.object({ spots: z.array(z.unknown()) });

function parseJson(buf: Buffer, label: string): unknown {
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new BackupImportError(`${label} 不是合法的 JSON`);
  }
}

function isSafeZipPath(name: string): boolean {
  if (!name || name.startsWith('/') || name.includes('\\') || name.includes('\0')) return false;
  const parts = name.split('/');
  return parts.every((p) => p !== '' && p !== '.' && p !== '..');
}

function isoOrFallback(value: string | undefined | null, fallback: string): string {
  if (!value) return fallback;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? fallback : d.toISOString();
}

export async function importUserBackup(
  deps: AppDeps,
  userId: string,
  zipBuf: Buffer,
): Promise<ImportOutcome> {
  if (zipBuf.length > MAX_IMPORT_ZIP_BYTES) {
    throw new BackupImportError(`备份文件过大（上限 ${Math.round(MAX_IMPORT_ZIP_BYTES / 1024 / 1024)}MB）`);
  }

  let entries;
  try {
    entries = readZip(zipBuf, {
      maxEntries: MAX_IMPORT_ENTRIES,
      maxEntryBytes: MAX_IMPORT_ENTRY_BYTES,
      maxTotalUncompressedBytes: MAX_IMPORT_TOTAL_UNCOMPRESSED_BYTES,
    });
  } catch (err) {
    throw new BackupImportError(err instanceof Error ? err.message : '无法解析备份 ZIP');
  }

  const entryMap = new Map<string, Buffer>();
  for (const entry of entries) {
    if (!isSafeZipPath(entry.name)) {
      throw new BackupImportError(`备份包含非法路径：${entry.name}`);
    }
    if (entryMap.has(entry.name)) {
      throw new BackupImportError(`备份包含重复条目：${entry.name}`);
    }
    entryMap.set(entry.name, entry.data);
  }

  const manifestBuf = entryMap.get('manifest.json');
  if (!manifestBuf) throw new BackupImportError('备份缺少 manifest.json');
  const manifestParsed = ManifestSchema.safeParse(parseJson(manifestBuf, 'manifest.json'));
  if (!manifestParsed.success) {
    throw new BackupImportError('不支持的备份格式或 schemaVersion（需要 shuttermap-backup v1）');
  }
  const manifest = manifestParsed.data;

  const spotsBuf = entryMap.get('spots.json');
  if (!spotsBuf) throw new BackupImportError('备份缺少 spots.json');
  const spotsFile = SpotsFileSchema.safeParse(parseJson(spotsBuf, 'spots.json'));
  if (!spotsFile.success) throw new BackupImportError('spots.json 格式不正确');

  const parsedSpots = spotsFile.data.spots.map((raw, idx) => {
    const parsed = SpotSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      throw new BackupImportError(`spots.json 第 ${idx + 1} 条不合法：${first?.path?.join('.')} ${first?.message}`);
    }
    return parsed.data;
  });
  if (new Set(parsedSpots.map((s) => s.id)).size !== parsedSpots.length) {
    throw new BackupImportError('spots.json 存在重复机位 id');
  }

  const parsedPhotos = manifest.photos.map((raw, idx) => {
    const parsed = PhotoSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      throw new BackupImportError(`manifest.json 照片第 ${idx + 1} 条不合法：${first?.path?.join('.')} ${first?.message}`);
    }
    return parsed.data;
  });

  const now = new Date().toISOString();
  const writtenFiles: string[] = [];

  try {
    // 1) 生成新机位行（不覆盖现有数据）
    const oldToNewSpot = new Map<string, string>();
    const spotInserts: Array<Record<string, unknown>> = [];
    const oldCoverByNewSpot = new Map<string, string | null>();
    for (const s of parsedSpots) {
      const newId = nanoid(8);
      oldToNewSpot.set(s.id, newId);
      const kind = s.kind ?? 'spot';
      const isExplore = kind === 'spot' && (s.isExplore ?? false);
      const visitStatus = isExplore ? 'unvisited' : (s.visitStatus ?? 'unvisited');
      const createdAt = isoOrFallback(s.createdAt, now);
      oldCoverByNewSpot.set(newId, s.coverPhotoId ?? null);
      spotInserts.push({
        id: newId,
        ownerId: userId,
        name: s.name,
        lat: s.lat,
        lng: s.lng,
        directionsDeg: JSON.stringify(normalizeDirectionsDeg(s.directionsDeg ?? [])),
        fovLengthM: s.fovLengthM ?? null,
        visitStatus,
        kind,
        isExplore: isExplore ? 1 : 0,
        focalMin: s.focalMin ?? null,
        focalMax: s.focalMax ?? null,
        tags: JSON.stringify(s.tags ?? []),
        notes: s.notes ?? '',
        createdAt,
        updatedAt: now,
      });
    }

    // 2) 处理照片文件（原图原样落盘 + 重新生成 web/thumb）
    const warnings: string[] = [];
    const oldToNewPhoto = new Map<string, { newId: string; newSpotId: string }>();
    const photoInserts: Array<Record<string, unknown>> = [];
    for (const p of parsedPhotos) {
      const newSpotId = oldToNewSpot.get(p.spotId);
      if (!newSpotId) {
        warnings.push(`跳过照片 ${p.id}：找不到所属机位 ${p.spotId}`);
        continue;
      }
      const originalBuf = p.originalZipPath ? entryMap.get(p.originalZipPath) : undefined;
      const webBuf = entryMap.get(p.webZipPath);
      if (p.originalZipPath && !originalBuf) {
        warnings.push(`照片 ${p.id} 缺少原图条目：${p.originalZipPath}`);
      }
      if (!webBuf) {
        warnings.push(`照片 ${p.id} 缺少网页图条目：${p.webZipPath}`);
      }
      if (!originalBuf && !webBuf) continue;

      const newPhotoId = nanoid(8);
      let stored;
      try {
        stored = await storeImportedPhoto(
          deps.mediaDir,
          newPhotoId,
          originalBuf
            ? { buf: originalBuf, ext: path.posix.extname(p.originalZipPath ?? '').toLowerCase() || '.jpg' }
            : null,
          webBuf ?? null,
        );
      } catch (err) {
        if (err instanceof UnsupportedImageError) {
          warnings.push(`跳过照片 ${p.id}：${err.message}`);
          continue;
        }
        throw err;
      }
      writtenFiles.push(
        path.join(deps.mediaDir, 'web', stored.fileWeb),
        path.join(deps.mediaDir, 'thumbs', stored.fileThumb),
      );
      if (stored.fileOriginal) {
        writtenFiles.push(path.join(deps.mediaDir, 'originals', stored.fileOriginal));
      }

      oldToNewPhoto.set(p.id, { newId: newPhotoId, newSpotId });
      photoInserts.push({
        id: newPhotoId,
        spotId: newSpotId,
        caption: p.caption,
        fileOriginal: stored.fileOriginal,
        fileWeb: stored.fileWeb,
        fileThumb: stored.fileThumb,
        width: stored.width ?? p.width ?? null,
        height: stored.height ?? p.height ?? null,
        takenAt: isoOrFallback(p.takenAt, '').trim() || null,
        exif: JSON.stringify(p.exif ?? {}),
        createdAt: isoOrFallback(p.createdAt, now),
      });
    }

    // 3) 封面映射（仅当封面照片确实属于该机位且已导入）
    const coverUpdates: Array<{ newPhotoId: string; newSpotId: string }> = [];
    for (const [newSpotId, oldCoverId] of oldCoverByNewSpot) {
      if (!oldCoverId) continue;
      const mapped = oldToNewPhoto.get(oldCoverId);
      if (mapped && mapped.newSpotId === newSpotId) {
        coverUpdates.push({ newPhotoId: mapped.newId, newSpotId });
      }
    }

    // 4) 事务写库
    const insertSpot = deps.db.prepare(
      `INSERT INTO spots (id, owner_id, name, lat, lng, directions_deg, fov_length_m, visit_status, kind, is_explore, focal_min, focal_max, tags, notes, created_at, updated_at)
       VALUES (@id, @ownerId, @name, @lat, @lng, @directionsDeg, @fovLengthM, @visitStatus, @kind, @isExplore, @focalMin, @focalMax, @tags, @notes, @createdAt, @updatedAt)`,
    );
    const insertPhoto = deps.db.prepare(
      `INSERT INTO photos (id, spot_id, caption, file_original, file_web, file_thumb, width, height, taken_at, exif, created_at)
       VALUES (@id, @spotId, @caption, @fileOriginal, @fileWeb, @fileThumb, @width, @height, @takenAt, @exif, @createdAt)`,
    );
    const updateCover = deps.db.prepare(
      'UPDATE spots SET cover_photo_id = ? WHERE id = ? AND owner_id = ?',
    );
    const tx = deps.db.transaction(() => {
      for (const s of spotInserts) insertSpot.run(s);
      for (const p of photoInserts) insertPhoto.run(p);
      for (const c of coverUpdates) updateCover.run(c.newPhotoId, c.newSpotId, userId);
    });
    tx();

    return {
      imported: { spots: spotInserts.length, photos: photoInserts.length },
      warnings,
    };
  } catch (err) {
    await Promise.all(writtenFiles.map((f) => unlink(f).catch(() => {})));
    if (err instanceof BackupImportError) throw err;
    throw err;
  }
}
