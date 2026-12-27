/**
 * 本地备份 ZIP 格式（Phase 1，ADR 0002/0004）：`GET /api/me/export` 输出的
 * manifest.json 与归档结构约定。导入恢复在 Phase 2 前补齐，届时按 schemaVersion 校验。
 */
import type { SpotDTO } from './api';
import type { PhotoExif } from './types';

export const BACKUP_FORMAT = 'shuttermap-backup';
export const BACKUP_SCHEMA_VERSION = 1;

export interface BackupPhotoRecord {
  id: string;
  spotId: string;
  caption: string;
  /** ZIP 内路径：media/originals/...（原样字节，保留 EXIF/GPS；未保留原图时缺失） */
  originalZipPath: string | null;
  /** ZIP 内路径：media/web/... */
  webZipPath: string;
  width: number | null;
  height: number | null;
  takenAt: string | null;
  exif: PhotoExif;
  createdAt: string;
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  appVersion: string;
  counts: {
    spots: number;
    photos: number;
    originals: number;
    warnings: number;
  };
  photos: BackupPhotoRecord[];
  warnings: string[];
}

export interface BackupSpotsFile {
  spots: SpotDTO[];
}

export type { SpotDTO };
