import type { Database } from 'better-sqlite3';
import type { PhotoDTO, SpotDTO, UserDTO } from '../shared/api';
import { SPOT_KINDS, VISIT_STATUSES } from '../shared/types';
import type { PhotoExif, SpotAccess, SpotKind, VisitStatus } from '../shared/types';
import type { Geocoder } from './services/geocoder';
import type { Mailer } from './services/mailer';
import type { Metrics } from './services/metrics';
import type { RateLimiter } from './services/rateLimit';

export interface AppDeps {
  db: Database;
  /** 绝对路径，如 <data>/media */
  mediaDir: string;
  version: string;
  geocoder: Geocoder;
  /** 天地图浏览器端 Key（SHUTTERMAP_TIANDITU_KEY）；null = 未配置，不下发天地图图层 */
  tiandituKey: string | null;
  /** Prometheus 指标（§7.20）；可选——未注入时 API 请求不计指标（测试与独立脚本零负担） */
  metrics?: Metrics;
  /** 会话有效期（天），缺省 30（Phase 1，ADR 0001） */
  sessionDays?: number;
  /** HTTPS 生产环境 cookie Secure；缺省 false（本地 http 调试可用，index.ts 按环境传入） */
  cookieSecure?: boolean;
  /** 每用户回收站保留上限，缺省 20（ADR 0002） */
  trashKeepPerUser?: number;
  /** 限流器（可注入固定时钟实现供测试）；缺省各路由自建内存实现 */
  rateLimiter?: RateLimiter;
  /** 邮件通道（Phase 3B）；缺省 disabled（依赖邮件的接口返回 503），index.ts 按环境注入 SMTP/console */
  mailer?: Mailer;
  /** 邮件链接站点根地址（SHUTTERMAP_PUBLIC_URL）；缺省本地开发地址 */
  publicUrl?: string;
  /**
   * 是否强制邮箱验证（Phase 3B 开关）：true=注册需收信验证、未验证禁止登录；false=本地开发免验证（注册即登录）。
   * 缺省 true（安全默认，测试与旧调用方不传即保持强制验证）；index.ts 按环境变量注入。
   */
  emailVerificationRequired?: boolean;
  /**
   * 是否显示标准底图（OSM，开关）：true=底图选项含「标准」；false=隐藏标准底图（生产默认）。
   * 缺省 true（测试与旧调用方保持原行为）；index.ts 按环境变量注入。
   */
  standardBasemapEnabled?: boolean;
}

export type { UserDTO };

export interface SpotRow {
  id: string;
  /** 归属用户（ADR 0001）；NULL 仅表示老库未认领数据 */
  owner_id: string | null;
  name: string;
  lat: number;
  lng: number;
  /** JSON number[]（多方位，队列①）；遗留列 direction_deg 不再映射 */
  directions_deg: string;
  /** FOV 锥长（米，队列②）；NULL=默认（DEFAULT_FOV_LENGTH_M） */
  fov_length_m: number | null;
  /** 拍摄状态三态（队列③）；默认 unvisited */
  visit_status: string;
  /** 标记类型（区域标记 §7.16）；默认 'spot' */
  kind: string;
  /** 探索机位（§7.17）：1=待确认点位 / 0=正式机位 */
  is_explore: number;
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

/** JSON 容错解析：directions_deg 异常（手改库/老版本脏数据）一律降级为空数组=未记录 */
const parseDirectionsDeg = (raw: string | null | undefined): number[] => {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  } catch {
    return [];
  }
};

/** 拍摄状态容错归一（队列③）：脏值（手改库/未知枚举）一律降级 unvisited */
export const normalizeVisitStatus = (raw: string): VisitStatus =>
  (VISIT_STATUSES as readonly string[]).includes(raw) ? (raw as VisitStatus) : 'unvisited';

/** 标记类型容错归一（区域标记 §7.16）：脏值（手改库/未知枚举）一律降级 'spot' */
export const normalizeSpotKind = (raw: string): SpotKind =>
  (SPOT_KINDS as readonly string[]).includes(raw) ? (raw as SpotKind) : 'spot';

export interface SpotDTOExtras {
  /** 所有者用户名（Phase 2 共享展示；自己机位可传当前用户名） */
  ownerUsername?: string;
  access?: SpotAccess;
  sharedGroups?: Array<{ id: string; name: string }>;
  /** 当前用户视角的拍摄状态（共享成员读 spot_user_status） */
  visitStatus?: VisitStatus;
}

/** DB 行 → SpotDTO（§6.3：图片字段返回完整相对 URL；Phase 2 增加 owner/access/共享组） */
export function toSpotDTO(row: SpotListRow, extras: SpotDTOExtras = {}): SpotDTO {
  return {
    id: row.id,
    ownerId: row.owner_id ?? '',
    ownerUsername: extras.ownerUsername ?? '',
    access: extras.access ?? 'owner',
    sharedGroups: extras.sharedGroups ?? [],
    name: row.name,
    lat: row.lat,
    lng: row.lng,
    directionsDeg: parseDirectionsDeg(row.directions_deg),
    fovLengthM: row.fov_length_m,
    visitStatus: extras.visitStatus ?? normalizeVisitStatus(row.visit_status),
    kind: normalizeSpotKind(row.kind),
    isExplore: row.is_explore === 1,
    focalMin: row.focal_min,
    focalMax: row.focal_max,
    tags: JSON.parse(row.tags) as string[],
    notes: row.notes,
    coverPhotoId: row.cover_photo_id,
    coverThumbUrl:
      row.cover_thumb && row.cover_photo_id ? `/api/media/${row.cover_photo_id}/thumb` : null,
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
    fileWeb: `/api/media/${row.id}/web`,
    fileThumb: `/api/media/${row.id}/thumb`,
    fileOriginal: row.file_original ? `/api/media/${row.id}/original` : null,
    width: row.width,
    height: row.height,
    takenAt: row.taken_at,
    exif: JSON.parse(row.exif) as PhotoExif,
    isCover: row.id === coverPhotoId,
    createdAt: row.created_at,
  };
}
