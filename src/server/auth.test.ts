import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from './db';
import { createApiApp } from './app';
import type { ApiApp } from './testHelpers';
import { extractSessionCookie, jsonInit, registerUser } from './testHelpers';
import { createGeocoder } from './services/geocoder';
import { createRateLimiter } from './services/rateLimit';
import type { MailMessage, Mailer } from './services/mailer';
import type { UserDTO } from '../shared/api';

let dataDir: string;
let db: ReturnType<typeof openDatabase>;
let app: ApiApp;
let clock = 1_000_000;
let limiter: ReturnType<typeof createRateLimiter>;
const sentMails: MailMessage[] = [];
const fakeMailer: Mailer = {
  kind: 'console',
  async send(message) {
    sentMails.push(message);
  },
};

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-auth-'));
  db = openDatabase(dataDir);
  clock = 1_000_000;
  limiter = createRateLimiter(() => clock);
  sentMails.length = 0;
  app = createApiApp({
    db,
    mediaDir: path.join(dataDir, 'media'),
    version: 'test',
    geocoder: createGeocoder(() => {
      throw new Error('测试中不应发起真实地名请求');
    }),
    tiandituKey: null,
    rateLimiter: limiter,
    mailer: fakeMailer,
    publicUrl: 'http://localhost',
  });
});

afterEach(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

async function codeFor(email: string): Promise<string> {
  const res = await app.request('/api/auth/verify-email/code', jsonInit({ email }));
  expect(res.status).toBe(204);
  const mail = sentMails[sentMails.length - 1];
  const match = /(\d{6})/.exec(mail.text);
  if (!match) throw new Error('验证码邮件中未找到 6 位验证码');
  return match[1];
}

describe('POST /api/auth/register（开放注册 + 6 位邮箱验证码）', () => {
  it('正例：先获取邮箱验证码，带码注册 201 UserDTO(emailVerified:true) + 建立会话 cookie 属性正确', async () => {
    const code = await codeFor('Alice@Example.com');
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0].to).toBe('alice@example.com');
    expect(sentMails[0].subject).toContain('验证码');
    expect(sentMails[0].text).not.toContain('verify-email?token=');

    const res = await app.request(
      '/api/auth/register',
      jsonInit({ email: 'Alice@Example.com', password: 'password123', username: 'Alice', code }),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as UserDTO & { password_hash?: unknown };
    expect(body.email).toBe('alice@example.com'); // 小写归一
    expect(body.username).toBe('Alice');
    expect(body.emailVerified).toBe(true);
    expect(typeof body.id).toBe('string');
    expect(body.password_hash).toBeUndefined();
    const setCookie = res.headers.getSetCookie?.().join(';') ?? res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('sm_session=');
    expect(setCookie.toLowerCase()).toContain('httponly');
    expect(setCookie.toLowerCase()).toContain('samesite=lax');
    expect(setCookie.toLowerCase()).toContain('path=/');
    expect(setCookie).not.toContain('Secure'); // 本地 http 默认 false
  });

  it('cookieSecure=true 时登录 Set-Cookie 带 Secure，且 HttpOnly/SameSite=Lax', async () => {
    const secureMailer: Mailer = { kind: 'console', async send() {} };
    const secureApp = createApiApp({
      db,
      mediaDir: path.join(dataDir, 'media'),
      version: 'test',
      geocoder: createGeocoder(() => {
        throw new Error('no network');
      }),
      tiandituKey: null,
      cookieSecure: true,
      rateLimiter: limiter,
      mailer: secureMailer,
      publicUrl: 'http://localhost',
    });
    const client = await registerUser(secureApp, db);
    const res = await secureApp.request(
      '/api/auth/login',
      jsonInit({ email: client.user.email, password: 'password123' }),
    );
    expect(res.status).toBe(200);
    const setCookie = res.headers.getSetCookie?.().join(';') ?? res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('Secure');
    expect(setCookie.toLowerCase()).toContain('httponly');
    expect(setCookie.toLowerCase()).toContain('samesite=lax');
    expect(setCookie.toLowerCase()).toContain('path=/');
  });

  it('反例：参数校验 400（邮箱/密码/用户名/缺少验证码）', async () => {
    for (const body of [
      { email: 'not-an-email', password: 'password123', username: 'okname' },
      { email: 'a@b.com', password: 'short', username: 'okname' },
      { email: 'a@b.com', password: 'password123', username: 'x' },
      { email: 'a@b.com', password: 'password123', username: 'okname' },
    ]) {
      const res = await app.request('/api/auth/register', jsonInit(body));
      expect(res.status).toBe(400);
      expect((await res.json()) as { error: string }).toHaveProperty('error');
    }
  });

  it('反例：邮箱（大小写不敏感）与用户名（大小写不敏感）重复 → 409', async () => {
    await registerUser(app, db, { email: 'dup@example.com', username: 'DupUser' });

    const dupEmail = await app.request(
      '/api/auth/register',
      jsonInit({ email: 'DUP@example.com', password: 'password123', username: 'other' }),
    );
    expect(dupEmail.status).toBe(409);
    expect((await dupEmail.json()) as { error: string }).toEqual({ error: '该邮箱已被注册' });

    const dupName = await app.request(
      '/api/auth/register',
      jsonInit({ email: 'other@example.com', password: 'password123', username: 'dupuser' }),
    );
    expect(dupName.status).toBe(409);
    expect((await dupName.json()) as { error: string }).toEqual({ error: '该用户名已被使用' });
  });
});

describe('POST /api/auth/login 与会话', () => {
  it('登录成功返回 UserDTO + cookie；GET /api/auth/me 返回当前用户；未登录 401', async () => {
    const client = await registerUser(app, db, { email: 'login@example.com', username: 'loginuser' });
    // 登出后重新登录
    await client.request('/api/auth/logout', { method: 'POST' });

    const wrong = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'login@example.com', password: 'wrong-password' }),
    );
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toEqual({ error: '邮箱或密码错误' });

    const noUser = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'nobody@example.com', password: 'password123' }),
    );
    expect(noUser.status).toBe(401);
    expect(await noUser.json()).toEqual({ error: '邮箱或密码错误' });

    const ok = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'LOGIN@example.com', password: 'password123' }),
    );
    expect(ok.status).toBe(200);
    const user = (await ok.json()) as UserDTO;
    expect(user.username).toBe('loginuser');
    const cookie = extractSessionCookie(ok);

    const me = await app.request('/api/auth/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(((await me.json()) as UserDTO).id).toBe(user.id);

    const unauth = await app.request('/api/auth/me');
    expect(unauth.status).toBe(401);
  });

  it('登出删除会话并清 cookie；旧 cookie 再访问 401', async () => {
    const client = await registerUser(app, db);
    const out = await client.request('/api/auth/logout', { method: 'POST' });
    expect(out.status).toBe(204);
    const setCookie = out.headers.getSetCookie?.().join(';') ?? out.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('sm_session=');
    const me = await app.request('/api/auth/me', { headers: { cookie: client.cookie } });
    expect(me.status).toBe(401);
  });

  it('会话过期：/api/auth/me 401 且数据库清理过期会话', async () => {
    const client = await registerUser(app, db);
    db.prepare('UPDATE sessions SET expires_at = ?').run(new Date(Date.now() - 1000).toISOString());
    const me = await app.request('/api/auth/me', { headers: { cookie: client.cookie } });
    expect(me.status).toBe(401);
    expect((db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n).toBe(0);
  });

  it('修改密码：旧密码错误 401；成功后吊销全部会话、旧 cookie 失效、新密码可登录', async () => {
    const client = await registerUser(app, db, { email: 'pw@example.com', username: 'pwuser' });

    const wrong = await client.json(
      '/api/auth/password',
      { currentPassword: 'bad-password', newPassword: 'newpassword123' },
      'PATCH',
    );
    expect(wrong.status).toBe(401);

    const ok = await client.json(
      '/api/auth/password',
      { currentPassword: 'password123', newPassword: 'newpassword123' },
      'PATCH',
    );
    expect(ok.status).toBe(204);

    const meOld = await app.request('/api/auth/me', { headers: { cookie: client.cookie } });
    expect(meOld.status).toBe(401);

    const oldLogin = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'pw@example.com', password: 'password123' }),
    );
    expect(oldLogin.status).toBe(401);

    const newLogin = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'pw@example.com', password: 'newpassword123' }),
    );
    expect(newLogin.status).toBe(200);
  });
});

describe('限流与 CSRF/Origin 校验（Phase 1 安全基线）', () => {
  it('注册限流：同一 IP 第 6 次 → 429 + Retry-After；窗口期后可恢复', async () => {
    for (let i = 0; i < 5; i++) {
      const code = await codeFor(`r${i}@example.com`);
      const res = await app.request(
        '/api/auth/register',
        jsonInit({
          email: `r${i}@example.com`,
          password: 'password123',
          username: `ruser${i}`,
          code,
        }),
      );
      expect(res.status).toBe(201);
    }
    const limited = await app.request(
      '/api/auth/register',
      jsonInit({ email: 'r5@example.com', password: 'password123', username: 'ruser5' }),
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    clock += 60 * 60 * 1000;
    const code5 = await codeFor('r5@example.com');
    const after = await app.request(
      '/api/auth/register',
      jsonInit({
        email: 'r5@example.com',
        password: 'password123',
        username: 'ruser5',
        code: code5,
      }),
    );
    expect(after.status).toBe(201);
  });

  it('登录限流：同一 IP+邮箱第 11 次 → 429', async () => {
    for (let i = 0; i < 10; i++) {
      const res = await app.request(
        '/api/auth/login',
        jsonInit({ email: 'nobody@example.com', password: 'password123' }),
      );
      expect(res.status).toBe(401);
    }
    const limited = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'nobody@example.com', password: 'password123' }),
    );
    expect(limited.status).toBe(429);
  });

  it('跨站 Origin / Sec-Fetch-Site 的非 GET 请求被拒绝（403）；同源放行', async () => {
    const client = await registerUser(app, db);
    const body = JSON.stringify({ name: 'x', lat: 1, lng: 1 });
    const crossOrigin = await app.request('/api/spots', {
      method: 'POST',
      body,
      headers: {
        cookie: client.cookie,
        'content-type': 'application/json',
        origin: 'https://evil.example',
      },
    });
    expect(crossOrigin.status).toBe(403);

    const crossSite = await app.request('/api/spots', {
      method: 'POST',
      body,
      headers: {
        cookie: client.cookie,
        'content-type': 'application/json',
        origin: 'http://localhost',
        'sec-fetch-site': 'cross-site',
      },
    });
    expect(crossSite.status).toBe(403);

    const sameOrigin = await app.request(`/api/spots`, {
      method: 'POST',
      body,
      headers: {
        cookie: client.cookie,
        'content-type': 'application/json',
        origin: 'http://localhost',
      },
    });
    expect(sameOrigin.status).toBe(201);
  });
});
