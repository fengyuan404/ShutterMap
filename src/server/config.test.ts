import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Hono } from 'hono';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from './db';
import { createApiApp } from './app';
import { createGeocoder } from './services/geocoder';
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

const buildApp = (tiandituKey: string | null, demoMode = false): Hono =>
  createApiApp({
    db,
    mediaDir: path.join(dataDir, 'media'),
    version: 'test',
    geocoder: createGeocoder(() => {
      throw new Error('测试中不应发起真实地名请求');
    }),
    tiandituKey,
    demoMode,
  });

describe('GET /api/config（契约：天地图瓦片/搜索模板下发）', () => {
  it('未配置 Key → 全部字段 null', async () => {
    const res = await buildApp(null).request('/api/config');
    expect(res.status).toBe(200);
    const body = (await res.json()) as AppConfigDTO;
    expect(body).toEqual({
      tiandituVecUrl: null,
      tiandituCvaUrl: null,
      tiandituImgUrl: null,
      tiandituCiaUrl: null,
      tiandituSearchUrl: null,
      demoMode: false,
    });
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
    expect(body.demoMode).toBe(false);
  });

  it('演示实例 → demoMode=true（个人部署不设 SHUTTERMAP_DEMO，恒 false）', async () => {
    const res = await buildApp(null, true).request('/api/config');
    expect(res.status).toBe(200);
    const body = (await res.json()) as AppConfigDTO;
    expect(body.demoMode).toBe(true);
    // 与天地图 Key 相互独立：未配置 Key 的演示实例同样可用（仅少一个底图档）
    expect(body.tiandituVecUrl).toBeNull();
  });
});
