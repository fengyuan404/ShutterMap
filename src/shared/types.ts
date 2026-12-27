/** 领域类型：Spot / Photo / FilterQuery（DEVELOPMENT.md §5） */

export const DIRECTION_SECTORS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type DirectionSector = (typeof DIRECTION_SECTORS)[number];

/** 拍摄状态三态（队列③）：一律手动标记，绝不从样张数量推导（样张可能是参考图） */
export const VISIT_STATUSES = ['unvisited', 'visited', 'shot'] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

/**
 * 标记类型（区域标记，DEVELOPMENT.md §7.16）：机位=精确点位（POI 语义），
 * 区域=大范围自然风光目的地（景区/徒步路线，AOI 语义、点锚定）；复用 spots 实体。
 */
export const SPOT_KINDS = ['spot', 'area'] as const;
export type SpotKind = (typeof SPOT_KINDS)[number];

/** 组内角色（Phase 2）：owner=建组者 / admin=管理成员与邀请 / member=普通成员 */
export const GROUP_ROLES = ['owner', 'admin', 'member'] as const;
export type GroupRole = (typeof GROUP_ROLES)[number];

/** 当前用户对某机位的访问身份（Phase 2）：owner=自己的机位 / shared=通过组共享可见 */
export const SPOT_ACCESS_LEVELS = ['owner', 'shared'] as const;
export type SpotAccess = (typeof SPOT_ACCESS_LEVELS)[number];

/**
 * 探索转正时自动补的标签（§7.17）：服务端 PATCH 在 isExplore 1→0 时合并，
 * 单一来源（服务端写库与测试断言共用）；普通标签，可删可筛可导出。
 */
export const EXPLORE_TAG = '探索转入';

export interface Spot {
  id: string;
  /** 允许空串，展示为"未命名机位" */
  name: string;
  lat: number;
  lng: number;
  /** 标记类型（§7.16）：'spot'=机位 / 'area'=区域（大范围目的地） */
  kind: SpotKind;
  /** 探索机位（§7.17）：地图探索时的待确认点位；仅 kind='spot' 可勾，状态强制未去 */
  isExplore: boolean;
  /** 拍摄朝向（可多个，扇形）：每项 0-359、正北=0 顺时针；空数组=未记录 */
  directionsDeg: number[];
  /** FOV 锥长（米，队列②）：null=默认（DEFAULT_FOV_LENGTH_M），固定不随地图缩放 */
  fovLengthM: number | null;
  /** 拍摄状态（队列③）：手动标记，默认 unvisited */
  visitStatus: VisitStatus;
  /** mm；定焦则 min=max */
  focalMin: number | null;
  focalMax: number | null;
  tags: string[];
  notes: string;
  coverPhotoId: string | null;
  /** ISO 8601 UTC */
  createdAt: string;
  updatedAt: string;
}

export interface PhotoExif {
  camera?: string;
  lens?: string;
  focal?: number;
  aperture?: number;
  shutter?: string;
  iso?: number;
}

export interface Photo {
  id: string;
  spotId: string;
  caption: string;
  /** 相对 media 根目录的路径，如 web/202609/ab12cd34.webp */
  fileOriginal: string | null;
  fileWeb: string;
  fileThumb: string;
  width: number | null;
  height: number | null;
  /** EXIF 拍摄时间 */
  takenAt: string | null;
  exif: PhotoExif;
  createdAt: string;
}

export interface FilterQuery {
  /**
   * 标记类型多选（§7.16/§7.17）：机位=正式机位（不含探索）/ 区域；与 explore 同层、命中任一即显示（OR）；
   * 缺省/空数组且 explore 未开=不筛
   */
  kinds?: SpotKind[];
  directionSectors?: DirectionSector[];
  /** 目标焦段范围最广端（mm）；与 focalMax 同时填写才生效（单边需求用 focalBand 快捷档） */
  focalMin?: number;
  /** 目标焦段范围最长端（mm）；与 focalMin 同时填写才生效 */
  focalMax?: number;
  /**
   * 最长端容差（只向上放宽，0.1=+10%）：查询上限 = focalMax×(1+tol)，最广端不放宽。
   * 缺省 0=不放宽；匹配仍为「机位焦段区间与查询区间有交集」。
   */
  focalMaxTolerance?: number;
  focalBand?: 'wide' | 'standard' | 'tele' | 'supertele';
  /** 拍摄状态多选（队列③；2026-10 由单选改多选）：命中任一即算，缺省/空数组不筛 */
  visitStatuses?: VisitStatus[];
  /** 探索机位（§7.17）：true=把探索加入类型选择（与 kinds 同层 OR，不是叠加 AND）；缺省不筛 */
  explore?: boolean;
  /** AND 语义 */
  tags?: string[];
  /** 名称/备注关键词 */
  q?: string;
}
