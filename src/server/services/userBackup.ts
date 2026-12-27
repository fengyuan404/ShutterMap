/**
 * 用户本地备份导出（Phase 1，ADR 0002/0004）：
 * - 仅当前用户未删除机位/照片；
 * - manifest.json + spots.json + spots.geojson + media/originals（原始字节，不二次压缩、保留 EXIF/GPS）+ media/web；
 * - 服务器不保存归档（由路由流式发送，无 backups/ 目录）。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  type BackupManifest,
  type BackupPhotoRecord,
} from '../../shared/backup';
import type { PhotoExif } from '../../shared/types';
import type { AppDeps, PhotoRow, SpotListRow } from '../mappers';
import { toSpotDTO } from '../mappers';
import type { StreamZipEntry } from './zipStream';

export interface UserBackupBundle {
  entries: StreamZipEntry[];
  manifest: BackupManifest;
}

export function buildUserBackup(
  deps: AppDeps,
  userId: string,
  exportedAt: Date = new Date(),
): UserBackupBundle {
  const { db, mediaDir } = deps;

  const spotRows = db
    .prepare(
      `SELECT s.*,
              (SELECT COUNT(*) FROM photos p WHERE p.spot_id = s.id) AS photo_count,
              cp.file_thumb AS cover_thumb
       FROM spots s
       LEFT JOIN photos cp ON cp.id = s.cover_photo_id
       WHERE s.owner_id = ? AND s.deleted_at IS NULL
       ORDER BY s.created_at DESC`,
    )
    .all(userId) as SpotListRow[];
  const owner = db.prepare('SELECT username FROM users WHERE id = ?').get(userId) as
    | { username: string }
    | undefined;
  const spots = spotRows.map((r) =>
    toSpotDTO(r, { ownerUsername: owner?.username ?? '', access: 'owner' }),
  );

  const photoRows = db
    .prepare(
      `SELECT p.*
       FROM photos p
       JOIN spots s ON s.id = p.spot_id
       WHERE s.owner_id = ? AND s.deleted_at IS NULL
       ORDER BY p.created_at DESC, p.id DESC`,
    )
    .all(userId) as PhotoRow[];

  const warnings: string[] = [];
  const mediaEntries: StreamZipEntry[] = [];
  const photoRecords: BackupPhotoRecord[] = [];
  const entryNames = new Set<string>();

  const pushFile = (zipPath: string, diskPath: string, label: string): boolean => {
    if (!fs.existsSync(diskPath) || !fs.statSync(diskPath).isFile()) {
      warnings.push(`缺少媒体文件：${label}`);
      return false;
    }
    if (!entryNames.has(zipPath)) {
      entryNames.add(zipPath);
      mediaEntries.push({ name: zipPath, filePath: diskPath });
    }
    return true;
  };

  for (const p of photoRows) {
    let originalZipPath: string | null = null;
    if (p.file_original) {
      const zipPath = `media/originals/${p.file_original}`;
      const diskPath = path.join(mediaDir, 'originals', p.file_original);
      if (pushFile(zipPath, diskPath, `media/originals/${p.file_original}`)) {
        originalZipPath = zipPath;
      }
    }
    const webZipPath = `media/web/${p.file_web}`;
    pushFile(webZipPath, path.join(mediaDir, 'web', p.file_web), `media/web/${p.file_web}`);

    let exif: PhotoExif = {};
    try {
      exif = JSON.parse(p.exif) as PhotoExif;
    } catch {
      warnings.push(`照片 EXIF 数据无法解析：${p.id}`);
    }
    photoRecords.push({
      id: p.id,
      spotId: p.spot_id,
      caption: p.caption,
      originalZipPath,
      webZipPath,
      width: p.width,
      height: p.height,
      takenAt: p.taken_at,
      exif,
      createdAt: p.created_at,
    });
  }

  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: exportedAt.toISOString(),
    appVersion: deps.version,
    counts: {
      spots: spots.length,
      photos: photoRecords.length,
      originals: photoRecords.filter((p) => p.originalZipPath != null).length,
      warnings: warnings.length,
    },
    photos: photoRecords,
    warnings,
  };

  const geojson = {
    type: 'FeatureCollection',
    features: spots.map((s) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
      properties: {
        id: s.id,
        name: s.name,
        kind: s.kind,
        isExplore: s.isExplore,
        visitStatus: s.visitStatus,
        directionsDeg: s.directionsDeg,
        focalMin: s.focalMin,
        focalMax: s.focalMax,
        fovLengthM: s.fovLengthM,
        tags: s.tags,
        notes: s.notes,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
      },
    })),
  };

  const jsonEntries: StreamZipEntry[] = [
    { name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') },
    { name: 'spots.json', data: Buffer.from(JSON.stringify({ spots }, null, 2), 'utf8') },
    { name: 'spots.geojson', data: Buffer.from(JSON.stringify(geojson, null, 2), 'utf8') },
  ];

  return { entries: [...jsonEntries, ...mediaEntries], manifest };
}
