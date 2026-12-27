/**
 * ★ 接口契约（DEVELOPMENT.md §6）—— server 与 client 的唯一依赖。
 * zod schema 即运行时校验，z.infer 即编译期类型；接口变更必须先改这里。
 */
import { z } from 'zod';
import { MAX_FOV_LENGTH_M, MIN_FOV_LENGTH_M } from './fov';
import { DIRECTION_SECTORS, SPOT_KINDS, VISIT_STATUSES } from './types';
import type {
  DirectionSector,
  FilterQuery,
  GroupRole,
  PhotoExif,
  SpotAccess,
  SpotKind,
  VisitStatus,
} from './types';

// ---------------------------------------------------------------------------
// 账号与认证（Phase 1，ADR 0001/0004）
// ---------------------------------------------------------------------------

const EmailField = z.string().trim().email('邮箱格式不正确').max(254);
const VerificationCodeField = z.string().trim().regex(/^\d{6}$/, '验证码为 6 位数字').max(6);

/** 注册：邮箱 + 密码 + 用户名 + 邮箱验证码；强制验证开启时 code 必填（本地免验证模式可省略） */
export const RegisterInput = z.object({
  email: EmailField,
  password: z.string().min(8, '密码至少 8 位').max(200),
  username: z.string().trim().min(2, '用户名至少 2 个字符').max(30),
  /** 邮箱验证码（6 位数字）；本地免验证模式（SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED=false）下不需要 */
  code: VerificationCodeField.optional(),
});
export type RegisterInput = z.infer<typeof RegisterInput>;

export const LoginInput = z.object({
  email: EmailField,
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof LoginInput>;

export const PasswordChangeInput = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8, '新密码至少 8 位').max(200),
});
export type PasswordChangeInput = z.infer<typeof PasswordChangeInput>;

/** 仅邮箱输入：获取邮箱验证码 / 忘记密码共用（服务端统一 204，防账号枚举） */
export const EmailOnlyInput = z.object({
  email: EmailField,
});
export type EmailOnlyInput = z.infer<typeof EmailOnlyInput>;

/** 校验邮箱验证码（用于已有未验证账号）：邮箱 + 6 位验证码 */
export const EmailVerifyCodeInput = z.object({
  email: EmailField,
  code: VerificationCodeField,
});
export type EmailVerifyCodeInput = z.infer<typeof EmailVerifyCodeInput>;

/** 修改邮箱确认链接的一次性 token 输入 */
export const EmailTokenInput = z.object({
  token: z.string().trim().min(1, '链接无效').max(200),
});
export type EmailTokenInput = z.infer<typeof EmailTokenInput>;

/** 自助重置密码：token + 新密码 */
export const ResetPasswordInput = z.object({
  token: z.string().trim().min(1, '链接无效').max(200),
  newPassword: z.string().min(8, '新密码至少 8 位').max(200),
});
export type ResetPasswordInput = z.infer<typeof ResetPasswordInput>;

/** 登录后修改邮箱：新邮箱 + 当前密码（向新邮箱发送确认链接后才生效） */
export const EmailChangeInput = z.object({
  newEmail: EmailField,
  currentPassword: z.string().min(1).max(200),
});
export type EmailChangeInput = z.infer<typeof EmailChangeInput>;

/** 未验证账号登录 / 未验证会话访问受保护接口时的错误码（response body `code`） */
export const EMAIL_NOT_VERIFIED_CODE = 'EMAIL_NOT_VERIFIED' as const;

/** 用户公开信息（绝不包含 password_hash；email 仅本人可见） */
export interface UserDTO {
  id: string;
  email: string;
  username: string;
  /** 邮箱是否已验证（Phase 3B：未验证不能登录） */
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 组与共享（Phase 2，ADR 0005）
// ---------------------------------------------------------------------------

export const GroupCreateInput = z.object({
  name: z.string().trim().min(1, '组名不能为空').max(60),
  description: z.string().max(300).default(''),
});
export type GroupCreateInput = z.infer<typeof GroupCreateInput>;

export const GroupUpdateInput = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  description: z.string().max(300).optional(),
});
export type GroupUpdateInput = z.infer<typeof GroupUpdateInput>;

/** 生成邀请码的选项：默认 7 天有效、不限次数；maxUses 可限制使用次数 */
export const InviteCreateInput = z.object({
  expiresInDays: z.number().int().min(1).max(30).optional(),
  maxUses: z.number().int().min(1).max(1000).nullable().optional(),
});
export type InviteCreateInput = z.infer<typeof InviteCreateInput>;

export const InviteRedeemInput = z.object({
  code: z.string().trim().min(4).max(64),
});
export type InviteRedeemInput = z.infer<typeof InviteRedeemInput>;

export const GroupMemberRoleInput = z.object({
  role: z.enum(['admin', 'member']),
});
export type GroupMemberRoleInput = z.infer<typeof GroupMemberRoleInput>;

export const SpotShareInput = z.object({
  groupId: z.string().min(1),
});
export type SpotShareInput = z.infer<typeof SpotShareInput>;

export const SpotStatusInput = z.object({
  visitStatus: z.enum(VISIT_STATUSES),
});
export type SpotStatusInput = z.infer<typeof SpotStatusInput>;

export interface GroupDTO {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  ownerName: string;
  myRole: GroupRole;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface GroupMemberDTO {
  userId: string;
  username: string;
  role: GroupRole;
  joinedAt: string;
}

export interface GroupDetailDTO {
  group: GroupDTO;
  members: GroupMemberDTO[];
}

export interface GroupInviteDTO {
  code: string;
  groupId: string;
  expiresAt: string | null;
  maxUses: number | null;
  usedCount: number;
  createdAt: string;
}

export interface SpotShareDTO {
  groupId: string;
  groupName: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// 机位 Spot
// ---------------------------------------------------------------------------

/**
 * DELETE /api/spots/:id 为软删除（打 deleted_at 标记，照片记录与文件原样保留）；
 * POST /api/spots/:id/restore 恢复；POST /api/spots/:id/purge 彻底删除（清照片与三档文件）。
 * GET /api/spots?deleted=1 返回回收站集合，默认只返回未删除。
 */
export const SpotCreateInput = z.object({
  name: z.string().max(120).default(''),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  // 多方位（队列①）：空数组=未记录；去重后最多 8 个（MAX_DIRECTIONS，shared/compass.ts 归一化）
  directionsDeg: z.array(z.number().int().min(0).max(359)).max(8).optional(),
  // FOV 锥长（队列②，用户拍板：默认 500m + 每机位字段，固定不随地图缩放）；null=显式重置为默认
  fovLengthM: z.number().int().min(MIN_FOV_LENGTH_M).max(MAX_FOV_LENGTH_M).nullable().optional(),
  // 拍摄状态（队列③）：手动标记；缺省由服务端落 'unvisited'
  visitStatus: z.enum(VISIT_STATUSES).optional(),
  // 标记类型（区域标记，§7.16）：'spot'=机位（精确点位，默认）/ 'area'=区域（大范围自然风光目的地）
  kind: z.enum(SPOT_KINDS).optional(),
  // 探索机位（§7.17）：待确认点位，仅机位可勾；true 时服务端强制拍摄状态 unvisited
  isExplore: z.boolean().optional(),
  focalMin: z.number().int().min(1).max(2000).nullable().optional(),
  focalMax: z.number().int().min(1).max(2000).nullable().optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  notes: z.string().max(5000).optional(),
});
export type SpotCreateInput = z.infer<typeof SpotCreateInput>;

/** PATCH 用的部分字段 schema（运行时校验）；类型层面与 §6.2 一致 */
export const SpotUpdateInput = SpotCreateInput.partial().extend({
  coverPhotoId: z.string().nullable().optional(),
});
export type SpotUpdateInput = z.infer<typeof SpotUpdateInput>;

export interface SpotDTO {
  id: string;
  /** 所有者用户 id / 用户名（Phase 2 共享展示用；不含邮箱） */
  ownerId: string;
  ownerUsername: string;
  /** 当前用户身份：owner=自己的机位 / shared=通过组共享可见（只读 + 自己的拍摄状态） */
  access: SpotAccess;
  /** 与当前用户相关的共享来源组：所有者=该机位分享到的自己所在组；共享成员=授予访问权的组 */
  sharedGroups: Array<{ id: string; name: string }>;
  name: string;
  lat: number;
  lng: number;
  /** 标记类型（§7.16）：'spot'=机位（精确点位）/ 'area'=区域（大范围目的地） */
  kind: SpotKind;
  /** 探索机位（§7.17）：待确认点位（仅机位可勾）；状态恒为 unvisited */
  isExplore: boolean;
  directionsDeg: number[];
  /** FOV 锥长（米，队列②）；null=默认（DEFAULT_FOV_LENGTH_M），固定不随缩放 */
  fovLengthM: number | null;
  /** 拍摄状态（队列③；Phase 2 起为「当前用户视角」的个人状态：共享成员互不影响） */
  visitStatus: VisitStatus;
  focalMin: number | null;
  focalMax: number | null;
  tags: string[];
  notes: string;
  coverPhotoId: string | null;
  /** 封面缩略图完整 URL，无封面为 null */
  coverThumbUrl: string | null;
  photoCount: number;
  /** 软删除标记；null=未删除（回收站中的机位非 null） */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 样张 Photo
// ---------------------------------------------------------------------------

/** 受保护媒体端点 `GET /api/media/:photoId/:variant` 的档位（ADR 0004） */
export const MEDIA_VARIANTS = ['web', 'thumb', 'original'] as const;
export type MediaVariant = (typeof MEDIA_VARIANTS)[number];

export interface PhotoDTO {
  id: string;
  spotId: string;
  caption: string;
  /** 完整 URL（§6.3：前端不自行拼路径）；Phase 1 起为受保护端点 `/api/media/:photoId/:variant` */
  fileWeb: string;
  fileThumb: string;
  fileOriginal: string | null;
  width: number | null;
  height: number | null;
  takenAt: string | null;
  exif: PhotoExif;
  isCover: boolean;
  createdAt: string;
}

export const PhotoUpdateInput = z.object({
  caption: z.string().max(300).optional(),
  isCover: z.boolean().optional(),
});
export type PhotoUpdateInput = z.infer<typeof PhotoUpdateInput>;

/**
 * GET /api/spots/:id/photos → PhotoDTO[]（按创建时间倒序）。
 * 开发期补充的列表端点（原 §6.1 只有上传端点；现已登记进 §6.1 端点总览）。
 */

// ---------------------------------------------------------------------------
// 地点搜索 / 健康 / 导入导出
// ---------------------------------------------------------------------------

export interface GeocodeResult {
  name: string;
  lat: number;
  lng: number;
  /** 行政区（如「郑州市 · 中原区」「武汉市 · 湖北省 · 中国」）；上游缺失时缺省 */
  region?: string;
}

export interface ReverseGeocodeResult {
  name: string;
}

/**
 * GET /api/geocode 查询参数（§7.8）。
 * bbox 为可选的「当前地图视野」：服务端据此给上游加**软性**视野偏置
 * （Photon lat/lon、Nominatim viewbox，不加 bounded=1，不硬性限定范围）。
 */
export interface GeocodeQuery {
  q: string;
  limit?: number;
  /** [minLng, minLat, maxLng, maxLat] */
  bbox?: [number, number, number, number];
}

export function parseGeocodeQuery(params: Record<string, string | undefined>): GeocodeQuery | null {
  const q = params.q?.trim();
  if (!q) return null;
  const p: GeocodeQuery = { q };
  if (params.limit && Number.isFinite(+params.limit)) {
    p.limit = Math.min(Math.max(Math.trunc(+params.limit), 1), 20);
  }
  const bbox = params.bbox?.split(',').map(Number);
  if (bbox?.length === 4 && bbox.every(Number.isFinite)) {
    p.bbox = [bbox[0], bbox[1], bbox[2], bbox[3]];
  }
  return p;
}

export function geocodeQueryToString(p: GeocodeQuery): string {
  const qs = new URLSearchParams({ q: p.q });
  if (p.limit != null) qs.set('limit', String(p.limit));
  if (p.bbox) qs.set('bbox', p.bbox.join(','));
  return qs.toString();
}

export interface HealthResponse {
  ok: true;
  version: string;
}

export interface ImportResult {
  imported: number;
}

/** POST /api/me/import（Phase 2）：本地备份 ZIP 导入结果 */
export interface ImportBackupResult {
  imported: { spots: number; photos: number };
  warnings: string[];
}

// ---------------------------------------------------------------------------
// 导出（GET /api/export，§7.14）：勾选机位带走查看/导入外部工具。
// amap = 高德「地图标记」批量导入模板 xlsx（wia.amap.com 上传，PC 端；
// 坐标在服务端输出端转 GCJ-02，存储全链路仍 WGS-84 §7.1）。
// GeoJSON 格式仍在 V2 候选队列，未实现。
// ---------------------------------------------------------------------------

export const EXPORT_FORMATS = ['amap'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export interface ExportParams {
  format: ExportFormat;
  /** 指定导出的机位 id（逗号分隔）；缺省 = 全部未删除机位 */
  ids?: string[];
  /** 高德「文件夹」列的值（支持 a/b 多级分组）；缺省 'ShutterMap' */
  folder?: string;
}

/** 解析导出查询参数；format 缺失/非法 → null（路由回 400） */
export function parseExportQuery(q: Record<string, string | undefined>): ExportParams | null {
  const format = q.format;
  if (!(EXPORT_FORMATS as readonly string[]).includes(format ?? '')) return null;
  const p: ExportParams = { format: format as ExportFormat };
  const ids = q.ids?.split(',').filter(Boolean);
  if (ids?.length) p.ids = ids;
  const folder = q.folder?.trim().slice(0, 120);
  if (folder) p.folder = folder;
  return p;
}

export function exportQueryToString(p: ExportParams): string {
  const qs = new URLSearchParams({ format: p.format });
  if (p.ids?.length) qs.set('ids', p.ids.join(','));
  if (p.folder) qs.set('folder', p.folder);
  return qs.toString();
}

// ---------------------------------------------------------------------------
// 运行时配置（GET /api/config，已登记 §6.1 端点总览；背景见 §7.1/§7.8/§7.15）
// 天地图 Key 只存服务端（SHUTTERMAP_TIANDITU_KEY），此处下发的是已拼好 tk 的
// 瓦片 URL 模板（{s}/{x}/{y}/{z} 由 Leaflet 填充），Key 不进前端构建产物；
// null = 服务端未配置，前端隐藏天地图图层入口（影像源切换器内隐藏天地图影像项）。
// ---------------------------------------------------------------------------

export interface AppConfigDTO {
  /** 天地图矢量底图模板（T=vec_w，EPSG:3857，与 Leaflet 默认 CRS 一致） */
  tiandituVecUrl: string | null;
  /** 天地图中文注记模板（T=cva_w，叠加在矢量底图上） */
  tiandituCvaUrl: string | null;
  /** 天地图卫星影像模板（T=img_w，卫星档影像源之一，§7.15） */
  tiandituImgUrl: string | null;
  /** 天地图影像注记模板（T=cia_w，叠加在卫星影像上，与 img 配对下发） */
  tiandituCiaUrl: string | null;
  /**
   * 天地图搜索接口 base URL（含 tk，客户端只追加 &postStr=…）。
   * 搜索接口强制浏览器端访问（服务端调用 403「权限类型错误」），
   * 故由浏览器直连，服务端代理仅作 Photon/Nominatim 回退（§7.8）。
   */
  tiandituSearchUrl: string | null;
  /**
   * 是否强制邮箱验证（Phase 3B 开关）：生产环境默认 true，本地非生产默认 false（注册即登录、不发验证邮件）。
   * 由服务端环境变量 SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED 覆盖。
   */
  emailVerificationRequired: boolean;
  /**
   * 是否显示「标准」底图（OSM，开关）：本地开发默认 true，生产默认 false（仅保留天地图/卫星）；
   * 由服务端环境变量 SHUTTERMAP_STANDARD_BASEMAP_ENABLED 覆盖。
   */
  standardBasemapEnabled: boolean;
}

// ---------------------------------------------------------------------------
// GET /api/spots 查询参数（§6.1：bbox,dirSectors,focalMin,focalMax,focalMaxTolerance,tags,q,visitStatuses）
// 编码/解析两端共用，保证语义一致；服务端保留筛选能力（§4）
// ---------------------------------------------------------------------------

export interface SpotListParams extends FilterQuery {
  /** [minLng, minLat, maxLng, maxLat] */
  bbox?: [number, number, number, number];
  /** true = 返回回收站（已软删除）集合 */
  deleted?: boolean;
}

const isSector = (v: string): v is DirectionSector =>
  (DIRECTION_SECTORS as readonly string[]).includes(v);

const isVisitStatus = (v: string): v is VisitStatus =>
  (VISIT_STATUSES as readonly string[]).includes(v);

const isSpotKind = (v: string): v is SpotKind =>
  (SPOT_KINDS as readonly string[]).includes(v);

export function parseSpotsQuery(q: Record<string, string | undefined>): SpotListParams {
  const p: SpotListParams = {};
  const bbox = q.bbox?.split(',').map(Number);
  if (bbox?.length === 4 && bbox.every(Number.isFinite)) {
    p.bbox = [bbox[0], bbox[1], bbox[2], bbox[3]];
  }
  const dir = q.dirSectors?.split(',').filter(isSector);
  if (dir?.length) p.directionSectors = dir;
  if (q.focalMin && Number.isFinite(+q.focalMin)) p.focalMin = +q.focalMin;
  if (q.focalMax && Number.isFinite(+q.focalMax)) p.focalMax = +q.focalMax;
  if (q.focalMaxTolerance && Number.isFinite(+q.focalMaxTolerance)) {
    p.focalMaxTolerance = +q.focalMaxTolerance;
  }
  const tags = q.tags?.split(',').filter(Boolean);
  if (tags?.length) p.tags = tags;
  if (q.q) p.q = q.q;
  const statuses = q.visitStatuses?.split(',').filter(isVisitStatus);
  if (statuses?.length) p.visitStatuses = statuses;
  const kinds = q.kinds?.split(',').filter(isSpotKind);
  if (kinds?.length) p.kinds = kinds;
  // 探索机位（§7.17）：把探索加入类型选择（与 kinds 同层 OR；机位=正式机位不含探索）
  if (q.explore === '1' || q.explore === 'true') p.explore = true;
  if (q.deleted === '1' || q.deleted === 'true') p.deleted = true;
  return p;
}

export function spotsQueryToString(p: SpotListParams): string {
  const qs = new URLSearchParams();
  if (p.bbox) qs.set('bbox', p.bbox.join(','));
  if (p.directionSectors?.length) qs.set('dirSectors', p.directionSectors.join(','));
  if (p.focalMin != null) qs.set('focalMin', String(p.focalMin));
  if (p.focalMax != null) qs.set('focalMax', String(p.focalMax));
  if (p.focalMaxTolerance != null) qs.set('focalMaxTolerance', String(p.focalMaxTolerance));
  if (p.tags?.length) qs.set('tags', p.tags.join(','));
  if (p.q) qs.set('q', p.q);
  if (p.visitStatuses?.length) qs.set('visitStatuses', p.visitStatuses.join(','));
  if (p.kinds?.length) qs.set('kinds', p.kinds.join(','));
  if (p.explore) qs.set('explore', '1');
  if (p.deleted) qs.set('deleted', '1');
  return qs.toString();
}

// ---------------------------------------------------------------------------
// 通用
// ---------------------------------------------------------------------------

export interface ApiError {
  error: string;
}
