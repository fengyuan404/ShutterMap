import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from './db';
import { createApiApp } from './app';
import type { ApiApp } from './testHelpers';
import { registerUser } from './testHelpers';
import type { GeocodeBias, Geocoder } from './services/geocoder';
import type { GeocodeResult } from '../shared/api';

let dataDir: string;
let db: ReturnType<typeof openDatabase>;
let cookie: string;

/** 记录调用参数的 fake geocoder（不发真实上游请求） */
function fakeGeocoder(options: { fail?: boolean } = {}): Geocoder & {
  calls: Array<{ q: string; limit?: number; bias?: GeocodeBias }>;
} {
  const calls: Array<{ q: string; limit?: number; bias?: GeocodeBias }> = [];
  return {
    calls,
    async geocode(q, limit, bias) {
      calls.push({ q, limit, bias });
      if (options.fail) throw new Error('上游不可用');
      const r: GeocodeResult = { name: q, region: '郑州市 · 中原区', lat: 34.75, lng: 113.65 };
      return [r];
    },
    async reverse() {
      return { name: '' };
    },
  };
}

const buildApp = (geocoder: Geocoder): ApiApp =>
  createApiApp({
    db,
    mediaDir: path.join(dataDir, 'media'),
    version: 'test',
    geocoder,
    tiandituKey: null,
  });

async function authedGet(geocoder: Geocoder, url: string): Promise<Response> {
  return buildApp(geocoder).request(url, { headers: { cookie } });
}

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-geocode-'));
  db = openDatabase(dataDir);
  const client = await registerUser(buildApp(fakeGeocoder()), db, {
    email: 'geo@example.com',
    username: 'geouser',
  });
  cookie = client.cookie;
});

afterAll(() => {
  // Windows 下必须先关库再删临时目录（WAL 文件占用）
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('GET /api/geocode（契约 §6.1，含视野偏置扩展；Phase 1 需登录）', () => {
  it('未登录 → 401 { error }', async () => {
    const res = await buildApp(fakeGeocoder()).request('/api/geocode?q=x');
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: string };
    expect(typeof body.error).toBe('string');
  });

  it('正例：q+limit+bbox，bbox 透传为偏置，返回 GeocodeResult[]（region 原样透传）', async () => {
    const geo = fakeGeocoder();
    const res = await authedGet(
      geo,
      '/api/geocode?q=%E9%83%91%E5%B7%9E%E4%B8%9C%E7%AB%99&limit=4&bbox=113.0,34.4,114.1,34.9',
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      { name: '郑州东站', region: '郑州市 · 中原区', lat: 34.75, lng: 113.65 },
    ]);
    expect(geo.calls).toEqual([
      { q: '郑州东站', limit: 4, bias: { bbox: [113.0, 34.4, 114.1, 34.9] } },
    ]);
  });

  it('省略 bbox → 不带偏置；limit 缺省 6', async () => {
    const geo = fakeGeocoder();
    const res = await authedGet(geo, '/api/geocode?q=%E4%B8%87%E7%A7%91%E5%9F%8E');
    expect(res.status).toBe(200);
    expect(geo.calls).toEqual([{ q: '万科城', limit: 6, bias: undefined }]);
  });

  it('非法 bbox（非 4 个数字）→ 忽略偏置不报错', async () => {
    const geo = fakeGeocoder();
    const res = await authedGet(geo, '/api/geocode?q=x&bbox=1,2,3');
    expect(res.status).toBe(200);
    expect(geo.calls[0].bias).toBeUndefined();
  });

  it('缺 q → 400 { error }', async () => {
    const res = await authedGet(fakeGeocoder(), '/api/geocode');
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(typeof body.error).toBe('string');
  });

  it('上游失败 → 502 { error }', async () => {
    const res = await authedGet(fakeGeocoder({ fail: true }), '/api/geocode?q=x');
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string };
    expect(typeof body.error).toBe('string');
  });
});
