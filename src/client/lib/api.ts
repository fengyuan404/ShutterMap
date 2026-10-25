/**
 * fetch 封装：泛型绑定 shared/api.ts 契约类型（§6.4）。
 * 错误统一抛 ApiRequestError（message 来自响应 { error }）。
 */
import { exportQueryToString, geocodeQueryToString, spotsQueryToString } from '../../shared/api';
import type {
  AppConfigDTO,
  BackupInfo,
  BackupResult,
  ExportParams,
  GeocodeResult,
  HealthResponse,
  PhotoDTO,
  PhotoUpdateInput,
  ReverseGeocodeResult,
  SpotCreateInput,
  SpotDTO,
  SpotListParams,
  SpotUpdateInput,
} from '../../shared/api';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch (err) {
    throw new ApiRequestError('网络请求失败，请检查服务是否启动', 0);
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `请求失败（HTTP ${res.status}）`;
    throw new ApiRequestError(message, res.status);
  }
  return data as T;
}

const jsonBody = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  health: () => request<HealthResponse>('/api/health'),
  getAppConfig: () => request<AppConfigDTO>('/api/config'),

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

  listBackups: () => request<BackupInfo[]>('/api/backups'),
  createBackup: () => request<BackupResult>('/api/backups', { method: 'POST' }),

  /** 导出机位（§7.14）：二进制下载不走 request<T>（非 JSON），单独处理错误与文件名 */
  downloadExport: async (params: ExportParams): Promise<{ blob: Blob; filename: string }> => {
    let res: Response;
    try {
      res = await fetch(`/api/export?${exportQueryToString(params)}`);
    } catch {
      throw new ApiRequestError('网络请求失败，请检查服务是否启动', 0);
    }
    if (!res.ok) {
      const data: unknown = await res.json().catch(() => null);
      const message =
        data && typeof data === 'object' && 'error' in data
          ? String((data as { error: unknown }).error)
          : `请求失败（HTTP ${res.status}）`;
      throw new ApiRequestError(message, res.status);
    }
    const cd = res.headers.get('content-disposition') ?? '';
    const match = /filename="([^"]+)"/.exec(cd);
    return { blob: await res.blob(), filename: match?.[1] ?? 'shuttermap-amap.xlsx' };
  },

  geocode: (q: string, opts?: { limit?: number; bbox?: [number, number, number, number] }) =>
    request<GeocodeResult[]>(`/api/geocode?${geocodeQueryToString({ q, ...opts })}`),
  reverseGeocode: (lat: number, lng: number) => {
    const qs = new URLSearchParams({ lat: String(lat), lng: String(lng) });
    return request<ReverseGeocodeResult>(`/api/geocode/reverse?${qs}`);
  },
};
