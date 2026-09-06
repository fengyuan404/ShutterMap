import type { Database } from 'better-sqlite3';
import type { PhotoDTO, SpotDTO } from '../shared/api';
import type { PhotoExif } from '../shared/types';
import type { Geocoder } from './services/geocoder';

export interface AppDeps {
  db: Database;
  /** 绝对路径，如 <data>/media */
  mediaDir: string;
  version: string;
  geocoder: Geocoder;
  /** 天地图浏览器端 Key（SHUTTERMAP_TIANDITU_KEY）；null = 未配置，不下发天地图图层 */
  tiandituKey: string | null;
}

export interface SpotRow {
  id: string;
  name: string;
  lat: number;
  lng: number;
  direction_deg: number | null;
  focal_min: number | null;
  focal_max: number | null;
  tags: string;
  notes: string;
  cover_photo_id: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SpotListRow extends SpotRow {
  photo_count: number;
  cover_thumb: string | null;
}

export interface PhotoRow {
  id: string;
  spot_id: string;
  caption: string;
  file_original: string | null;
  file_web: string;
  file_thumb: string;
  width: number | null;
  height: number | null;
  taken_at: string | null;
  exif: string;
  created_at: string;
}

/** DB 行 → SpotDTO（§6.3：图片字段返回完整相对 URL） */
export function toSpotDTO(row: SpotListRow): SpotDTO {
  return {
    id: row.id,
    name: row.name,
    lat: row.lat,
    lng: row.lng,
    directionDeg: row.direction_deg,
    focalMin: row.focal_min,
    focalMax: row.focal_max,
    tags: JSON.parse(row.tags) as string[],
    notes: row.notes,
    coverPhotoId: row.cover_photo_id,
    coverThumbUrl: row.cover_thumb ? `/media/thumbs/${row.cover_thumb}` : null,
    photoCount: row.photo_count,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPhotoDTO(row: PhotoRow, coverPhotoId: string | null): PhotoDTO {
  return {
    id: row.id,
    spotId: row.spot_id,
    caption: row.caption,
    fileWeb: `/media/web/${row.file_web}`,
    fileThumb: `/media/thumbs/${row.file_thumb}`,
    fileOriginal: row.file_original ? `/media/originals/${row.file_original}` : null,
    width: row.width,
    height: row.height,
    takenAt: row.taken_at,
    exif: JSON.parse(row.exif) as PhotoExif,
    isCover: row.id === coverPhotoId,
    createdAt: row.created_at,
  };
}
