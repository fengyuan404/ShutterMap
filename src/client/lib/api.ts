/**
 * fetch 封装：泛型绑定 shared/api.ts 契约类型（§6.4）。
 * 错误统一抛 ApiRequestError（message 来自响应 { error }）。
 * Phase 1：401 统一触发未认证回调（登录/注册/me/改密接口除外，由页面自行展示错误）。
 */
import { exportQueryToString, geocodeQueryToString, spotsQueryToString } from '../../shared/api';
import type {
  AppConfigDTO,
  EmailChangeInput,
  EmailOnlyInput,
  EmailTokenInput,
  ExportParams,
  GeocodeResult,
  GroupCreateInput,
  GroupDetailDTO,
  GroupDTO,
  GroupInviteDTO,
  GroupMemberDTO,
  GroupMemberRoleInput,
  GroupUpdateInput,
  HealthResponse,
  ImportBackupResult,
  InviteCreateInput,
  LoginInput,
  PasswordChangeInput,
  PhotoDTO,
  PhotoUpdateInput,
  RegisterInput,
  ResetPasswordInput,
  ReverseGeocodeResult,
  SpotCreateInput,
  SpotDTO,
  SpotListParams,
  SpotShareDTO,
  SpotUpdateInput,
  UserDTO,
} from '../../shared/api';
import type { VisitStatus } from '../../shared/types';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    /** 服务端结构化错误码（如 EMAIL_NOT_VERIFIED）；普通错误为 undefined */
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

function parseErrorCode(data: unknown): string | undefined {
  if (data && typeof data === 'object' && 'code' in data) {
    const code = (data as { code: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return undefined;
}

let unauthorizedHandler: (() => void) | null = null;

/** AuthGate 注册：其他接口 401 时清理登录态并回到登录页 */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

const AUTH_EXEMPT_PATHS = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/me',
  '/api/auth/password',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/verify-email',
  '/api/auth/verify-email/resend',
  '/api/auth/email-change',
  '/api/auth/email-change/confirm',
];

function isAuthExempt(path: string): boolean {
  return AUTH_EXEMPT_PATHS.some((p) => path === p || path.startsWith(`${p}?`));
}

function handleUnauthorized(path: string, status: number): void {
  if (status === 401 && !isAuthExempt(path)) unauthorizedHandler?.();
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiRequestError('网络请求失败，请检查服务是否启动', 0);
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    handleUnauthorized(path, res.status);
    const message =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `请求失败（HTTP ${res.status}）`;
    throw new ApiRequestError(message, res.status, parseErrorCode(data));
  }
  return data as T;
}

const jsonBody = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

async function downloadZip(path: string, fallbackName: string): Promise<{ blob: Blob; filename: string }> {
  let res: Response;
  try {
    res = await fetch(path);
  } catch {
    throw new ApiRequestError('网络请求失败，请检查服务是否启动', 0);
  }
  if (!res.ok) {
    handleUnauthorized(path, res.status);
    const data: unknown = await res.json().catch(() => null);
    const message =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `请求失败（HTTP ${res.status}）`;
    throw new ApiRequestError(message, res.status);
  }
  const cd = res.headers.get('content-disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(cd);
  return { blob: await res.blob(), filename: match?.[1] ?? fallbackName };
}

export const api = {
  health: () => request<HealthResponse>('/api/health'),
  getAppConfig: () => request<AppConfigDTO>('/api/config'),

  // —— 账号与认证 ——
  register: (body: RegisterInput) => request<UserDTO>('/api/auth/register', jsonBody(body)),
  login: (body: LoginInput) => request<UserDTO>('/api/auth/login', jsonBody(body)),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
  me: () => request<UserDTO>('/api/auth/me'),
  changePassword: (body: PasswordChangeInput) =>
    request<void>('/api/auth/password', { ...jsonBody(body), method: 'PATCH' }),
  /** 邮箱验证（前端深链页面 POST token 消费；GET 链接本身不消费） */
  verifyEmail: (body: EmailTokenInput) =>
    request<void>('/api/auth/verify-email', jsonBody(body)),
  /** 重发验证邮件（服务端始终 204，防枚举） */
  resendVerification: (body: EmailOnlyInput) =>
    request<void>('/api/auth/verify-email/resend', jsonBody(body)),
  /** 忘记密码：发送重置邮件（服务端始终 204，防枚举） */
  forgotPassword: (body: EmailOnlyInput) =>
    request<void>('/api/auth/forgot-password', jsonBody(body)),
  /** 消费重置令牌设置新密码（成功后服务端吊销全部会话） */
  resetPassword: (body: ResetPasswordInput) =>
    request<void>('/api/auth/reset-password', jsonBody(body)),
  /** 登录后申请修改邮箱：校验当前密码并向新邮箱发送确认链接 */
  requestEmailChange: (body: EmailChangeInput) =>
    request<void>('/api/auth/email-change', jsonBody(body)),
  /** 消费修改邮箱确认令牌（成功后需用新邮箱重新登录） */
  confirmEmailChange: (body: EmailTokenInput) =>
    request<void>('/api/auth/email-change/confirm', jsonBody(body)),
  /** 本地备份下载：ZIP（原图原样 + 元数据，服务端不保存） */
  downloadMyBackup: () => downloadZip('/api/me/export', 'shuttermap-backup.zip'),
  /** 本地备份导入：直接以 ZIP 二进制流上传（不设整个 ZIP 大小上限），恢复为当前用户的新机位/照片 */
  importMyBackup: (file: File) =>
    request<ImportBackupResult>('/api/me/import', {
      method: 'POST',
      body: file,
      headers: { 'content-type': 'application/zip' },
    }),

  listSpots: (params?: SpotListParams) => {
    const qs = params ? spotsQueryToString(params) : '';
    return request<SpotDTO[]>(`/api/spots${qs ? `?${qs}` : ''}`);
  },
  createSpot: (body: SpotCreateInput) => request<SpotDTO>('/api/spots', jsonBody(body)),
  updateSpot: (id: string, body: SpotUpdateInput) =>
    request<SpotDTO>(`/api/spots/${id}`, { ...jsonBody(body), method: 'PATCH' }),
  deleteSpot: (id: string) => request<void>(`/api/spots/${id}`, { method: 'DELETE' }),
  restoreSpot: (id: string) => request<SpotDTO>(`/api/spots/${id}/restore`, { method: 'POST' }),
  purgeSpot: (id: string) => request<void>(`/api/spots/${id}/purge`, { method: 'POST' }),
  /** 修改当前用户视角的拍摄状态（共享成员只影响自己的状态） */
  setSpotStatus: (id: string, visitStatus: VisitStatus) =>
    request<SpotDTO>(`/api/spots/${id}/status`, {
      ...jsonBody({ visitStatus }),
      method: 'PATCH',
    }),

  // —— 组与共享（Phase 2）——
  listGroups: () => request<GroupDTO[]>('/api/groups'),
  createGroup: (body: GroupCreateInput) => request<GroupDTO>('/api/groups', jsonBody(body)),
  getGroup: (id: string) => request<GroupDetailDTO>(`/api/groups/${id}`),
  updateGroup: (id: string, body: GroupUpdateInput) =>
    request<GroupDTO>(`/api/groups/${id}`, { ...jsonBody(body), method: 'PATCH' }),
  deleteGroup: (id: string) => request<void>(`/api/groups/${id}`, { method: 'DELETE' }),
  removeGroupMember: (groupId: string, userId: string) =>
    request<void>(`/api/groups/${groupId}/members/${userId}`, { method: 'DELETE' }),
  setGroupMemberRole: (groupId: string, userId: string, body: GroupMemberRoleInput) =>
    request<GroupMemberDTO>(`/api/groups/${groupId}/members/${userId}`, {
      ...jsonBody(body),
      method: 'PATCH',
    }),
  leaveGroup: (id: string) => request<void>(`/api/groups/${id}/leave`, { method: 'POST' }),
  createGroupInvite: (id: string, body: InviteCreateInput = {}) =>
    request<GroupInviteDTO>(`/api/groups/${id}/invites`, jsonBody(body)),
  redeemInvite: (code: string) =>
    request<GroupDTO>('/api/invites/redeem', jsonBody({ code })),
  listSpotShares: (spotId: string) => request<SpotShareDTO[]>(`/api/spots/${spotId}/shares`),
  shareSpot: (spotId: string, groupId: string) =>
    request<SpotShareDTO>(`/api/spots/${spotId}/shares`, jsonBody({ groupId })),
  unshareSpot: (spotId: string, groupId: string) =>
    request<void>(`/api/spots/${spotId}/shares/${groupId}`, { method: 'DELETE' }),

  /** 上传样张（multipart，服务端完成 EXIF 解析与三档压缩） */
  uploadPhotos: (spotId: string, files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append('files[]', f);
    return request<PhotoDTO[]>(`/api/spots/${spotId}/photos`, { method: 'POST', body: form });
  },
  updatePhoto: (id: string, body: PhotoUpdateInput) =>
    request<PhotoDTO>(`/api/photos/${id}`, { ...jsonBody(body), method: 'PATCH' }),
  deletePhoto: (id: string) => request<void>(`/api/photos/${id}`, { method: 'DELETE' }),

  listSpotPhotos: (spotId: string) =>
    request<PhotoDTO[]>(`/api/spots/${spotId}/photos`),

  /** 导出机位（§7.14）：二进制下载不走 request<T>（非 JSON），单独处理错误与文件名 */
  downloadExport: (params: ExportParams): Promise<{ blob: Blob; filename: string }> =>
    downloadZip(`/api/export?${exportQueryToString(params)}`, 'shuttermap-amap.xlsx'),

  geocode: (q: string, opts?: { limit?: number; bbox?: [number, number, number, number] }) =>
    request<GeocodeResult[]>(`/api/geocode?${geocodeQueryToString({ q, ...opts })}`),
  reverseGeocode: (lat: number, lng: number) => {
    const qs = new URLSearchParams({ lat: String(lat), lng: String(lng) });
    return request<ReverseGeocodeResult>(`/api/geocode/reverse?${qs}`);
  },
};
