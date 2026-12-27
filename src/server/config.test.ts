import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from './db';
import { createApiApp } from './app';
import type { ApiApp } from './testHelpers';
import { createGeocoder } from './services/geocoder';
import { resolveStandardBasemapEnabled } from './services/config';
import type { AppConfigDTO } from '../shared/api';

let dataDir: string;
let db: ReturnType<typeof openDatabase>;

beforeAll(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-config-'));
  db = openDatabase(dataDir);
});

afterAll(() => {
  // Windows 下必须先关库再删临时目录（WAL 文件占用）
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const buildApp = (
  tiandituKey: string | null,
  emailVerificationRequired?: boolean,
  standardBasemapEnabled?: boolean,
): ApiApp =>
  createApiApp({
    db,
    mediaDir: path.join(dataDir, 'media'),
    version: 'test',
    geocoder: createGeocoder(() => {
      throw new Error('测试中不应发起真实地名请求');
    }),
    tiandituKey,
    ...(emailVerificationRequired === undefined ? {} : { emailVerificationRequired }),
    ...(standardBasemapEnabled === undefined ? {} : { standardBasemapEnabled }),
  });

describe('GET /api/config（契约：天地图瓦片/搜索模板下发，公开端点）', () => {
  it('未配置 Key → 全部字段 null，且无 demoMode 字段', async () => {
    const res = await buildApp(null).request('/api/config');
    expect(res.status).toBe(200);
    const body = (await res.json()) as AppConfigDTO & { demoMode?: unknown };
    expect(body).toEqual({
      tiandituVecUrl: null,
      tiandituCvaUrl: null,
      tiandituImgUrl: null,
      tiandituCiaUrl: null,
      tiandituSearchUrl: null,
      emailVerificationRequired: true,
      standardBasemapEnabled: true,
    });
    expect(body.demoMode).toBeUndefined();
  });

  it('邮件验证开关：缺省 true（强制验证），显式 false（本地免验证模式）随配置下发', async () => {
    const on = await buildApp(null).request('/api/config');
    expect(((await on.json()) as AppConfigDTO).emailVerificationRequired).toBe(true);
    const off = await buildApp(null, false).request('/api/config');
    expect(((await off.json()) as AppConfigDTO).emailVerificationRequired).toBe(false);
  });

  it('标准底图开关：缺省 true（显示标准底图），显式 false（生产隐藏标准底图）随配置下发', async () => {
    const on = await buildApp(null).request('/api/config');
    expect(((await on.json()) as AppConfigDTO).standardBasemapEnabled).toBe(true);
    const off = await buildApp(null, undefined, false).request('/api/config');
    const body = (await off.json()) as AppConfigDTO;
    expect(body.standardBasemapEnabled).toBe(false);
  });

  it('resolveStandardBasemapEnabled：本地非生产默认显示、生产默认隐藏、显式环境变量优先', () => {
    expect(resolveStandardBasemapEnabled({})).toBe(true);
    expect(resolveStandardBasemapEnabled({ NODE_ENV: 'development' })).toBe(true);
    expect(resolveStandardBasemapEnabled({ NODE_ENV: 'production' })).toBe(false);
    expect(
      resolveStandardBasemapEnabled({
        NODE_ENV: 'production',
        SHUTTERMAP_STANDARD_BASEMAP_ENABLED: 'true',
      }),
    ).toBe(true);
    expect(
      resolveStandardBasemapEnabled({
        NODE_ENV: 'development',
        SHUTTERMAP_STANDARD_BASEMAP_ENABLED: 'false',
      }),
    ).toBe(false);
  });

  it('已配置 Key → 下发含 tk 的 vec_w/cva_w/img_w/cia_w 模板与搜索 base URL', async () => {
    const res = await buildApp('abc123def456').request('/api/config');
    expect(res.status).toBe(200);
    const body = (await res.json()) as AppConfigDTO;
    expect(body.tiandituVecUrl).toContain('https://t{s}.tianditu.gov.cn/DataServer?T=vec_w');
    expect(body.tiandituVecUrl).toContain('tk=abc123def456');
    expect(body.tiandituCvaUrl).toContain('https://t{s}.tianditu.gov.cn/DataServer?T=cva_w');
    expect(body.tiandituCvaUrl).toContain('tk=abc123def456');
    // 卫星档影像源（§7.15）：img_w 影像 + cia_w 影像注记
    expect(body.tiandituImgUrl).toContain('https://t{s}.tianditu.gov.cn/DataServer?T=img_w');
    expect(body.tiandituImgUrl).toContain('tk=abc123def456');
    expect(body.tiandituCiaUrl).toContain('https://t{s}.tianditu.gov.cn/DataServer?T=cia_w');
    expect(body.tiandituCiaUrl).toContain('tk=abc123def456');
    expect(body.tiandituSearchUrl).toContain('https://api.tianditu.gov.cn/v2/search?type=query');
    expect(body.tiandituSearchUrl).toContain('tk=abc123def456');
  });

  it('安全响应头存在（X-Content-Type-Options / X-Frame-Options / Referrer-Policy）', async () => {
    const res = await buildApp(null).request('/api/config');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  });
});
