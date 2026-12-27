import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from './db';
import { createApiApp } from './app';
import type { ApiApp, TestClient } from './testHelpers';
import { extractSessionCookie, jsonInit, registerUser } from './testHelpers';
import { createGeocoder } from './services/geocoder';
import { createRateLimiter } from './services/rateLimit';
import { createMetrics } from './services/metrics';
import { createSession } from './services/session';
import { resolveEmailVerificationRequired } from './services/auth';
import { createUser, findUserByEmail, markEmailVerified } from './services/users';
import { verifyUserEmailByAdmin } from './services/emailAuth';
import type { MailMessage, Mailer } from './services/mailer';
import type { UserDTO } from '../shared/api';

let dataDir: string;
let db: ReturnType<typeof openDatabase>;
let app: ApiApp;
let clock = 1_000_000;
let limiter: ReturnType<typeof createRateLimiter>;
const sentMails: MailMessage[] = [];
let mailError: Error | null = null;

const fakeMailer: Mailer = {
  kind: 'console',
  async send(message) {
    if (mailError) throw mailError;
    sentMails.push(message);
  },
};

function buildApp(over: Partial<Parameters<typeof createApiApp>[0]> = {}): ApiApp {
  return createApiApp({
    db,
    mediaDir: path.join(dataDir, 'media'),
    version: 'test',
    geocoder: createGeocoder(() => {
      throw new Error('测试中不应发起真实地名请求');
    }),
    tiandituKey: null,
    rateLimiter: limiter,
    mailer: fakeMailer,
    publicUrl: 'https://shuttermap.test/',
    ...over,
  });
}

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-email-'));
  db = openDatabase(dataDir);
  clock = 1_000_000;
  limiter = createRateLimiter(() => clock);
  sentMails.length = 0;
  mailError = null;
  app = buildApp();
});

afterEach(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function extractCode(text: string): string {
  const match = /(\d{6})/.exec(text);
  if (!match) throw new Error('邮件中未找到 6 位验证码');
  return match[1];
}

async function sendCodeFor(targetApp: ApiApp, email: string): Promise<string> {
  const res = await targetApp.request('/api/auth/verify-email/code', jsonInit({ email }));
  expect(res.status).toBe(204);
  return extractCode(sentMails[sentMails.length - 1].text);
}

function jsonWithIp(body: unknown, ip: string): RequestInit {
  return {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', origin: 'http://localhost', 'x-forwarded-for': ip },
  };
}

describe('注册与 6 位邮箱验证码验证', () => {
  it('获取验证码 → 邮件含 6 位码 → 带码注册 201 并自动建立会话（已验证）', async () => {
    const code = await sendCodeFor(app, 'new@example.com');
    expect(code).toMatch(/^\d{6}$/);
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0].to).toBe('new@example.com');
    expect(sentMails[0].subject).toContain('验证码');
    expect(sentMails[0].text).not.toContain('verify-email?token=');

    const res = await app.request(
      '/api/auth/register',
      jsonInit({ email: 'new@example.com', password: 'password123', username: 'newuser', code }),
    );
    expect(res.status).toBe(201);
    const user = (await res.json()) as UserDTO;
    expect(user.email).toBe('new@example.com');
    expect(user.emailVerified).toBe(true);
    const cookie = extractSessionCookie(res);
    const me = await app.request('/api/auth/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(((await me.json()) as UserDTO).emailVerified).toBe(true);
    const login = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'new@example.com', password: 'password123' }),
    );
    expect(login.status).toBe(200);
    // 验证码一次性、成功后无残留
    expect((db.prepare('SELECT COUNT(*) AS n FROM email_codes').get() as { n: number }).n).toBe(0);
  });

  it('错误验证码 400 不建账号，失败 5 次后正确码也作废', async () => {
    const code = await sendCodeFor(app, 'attempt@example.com');
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    for (let i = 0; i < 5; i++) {
      const res = await app.request(
        '/api/auth/register',
        jsonWithIp(
          { email: 'attempt@example.com', password: 'password123', username: 'attemptuser', code: wrong },
          `10.9.0.${i + 1}`,
        ),
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: '验证码无效或已过期' });
    }
    expect(findUserByEmail(db, 'attempt@example.com')).toBeUndefined();
    const correct = await app.request(
      '/api/auth/register',
      jsonWithIp(
        { email: 'attempt@example.com', password: 'password123', username: 'attemptuser', code },
        '10.9.0.99',
      ),
    );
    expect(correct.status).toBe(400);
    expect(findUserByEmail(db, 'attempt@example.com')).toBeUndefined();
  });

  it('验证码过期 400；重发新码使旧码失效', async () => {
    const expiredCode = await sendCodeFor(app, 'expire@example.com');
    db.prepare('UPDATE email_codes SET expires_at = ? WHERE email = ?').run(
      new Date(Date.now() - 1000).toISOString(),
      'expire@example.com',
    );
    const expired = await app.request(
      '/api/auth/register',
      jsonWithIp(
        { email: 'expire@example.com', password: 'password123', username: 'expireuser', code: expiredCode },
        '10.8.0.1',
      ),
    );
    expect(expired.status).toBe(400);

    const first = await sendCodeFor(app, 'resend@example.com');
    clock += 61_000;
    const second = await sendCodeFor(app, 'resend@example.com');
    expect(second).not.toBe(first);
    const old = await app.request(
      '/api/auth/register',
      jsonWithIp(
        { email: 'resend@example.com', password: 'password123', username: 'resenduser', code: first },
        '10.8.0.2',
      ),
    );
    expect(old.status).toBe(400);
    const ok = await app.request(
      '/api/auth/register',
      jsonWithIp(
        { email: 'resend@example.com', password: 'password123', username: 'resenduser', code: second },
        '10.8.0.3',
      ),
    );
    expect(ok.status).toBe(201);
  });

  it('未验证存量账号：登录 403 → 发码并校验成功 → 可登录；验证码一次性', async () => {
    await createUser(db, {
      email: 'legacy@example.com',
      username: 'legacyuser',
      password: 'password123',
    });
    const blocked = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'legacy@example.com', password: 'password123' }),
    );
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toEqual({
      error: '请先完成邮箱验证后再登录',
      code: 'EMAIL_NOT_VERIFIED',
    });

    const code = await sendCodeFor(app, 'legacy@example.com');
    const verify = await app.request(
      '/api/auth/verify-email',
      jsonInit({ email: 'legacy@example.com', code }),
    );
    expect(verify.status).toBe(204);
    const reused = await app.request(
      '/api/auth/verify-email',
      jsonInit({ email: 'legacy@example.com', code }),
    );
    expect(reused.status).toBe(400);
    expect(await reused.json()).toEqual({ error: '验证码无效或已过期' });

    const ok = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'legacy@example.com', password: 'password123' }),
    );
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as UserDTO).emailVerified).toBe(true);
  });

  it('发送验证码：未知邮箱也发（注册用）；已验证账号不发；冷却与邮箱限流生效', async () => {
    const first = await app.request(
      '/api/auth/verify-email/code',
      jsonInit({ email: 'unknown@example.com' }),
    );
    expect(first.status).toBe(204);
    expect(sentMails).toHaveLength(1);

    const verifiedClient = await registerUser(app, db, {
      email: 'verified@example.com',
      username: 'verifieduser',
    });
    expect(verifiedClient.user.emailVerified).toBe(true);
    const verifiedResend = await app.request(
      '/api/auth/verify-email/code',
      jsonInit({ email: 'verified@example.com' }),
    );
    expect(verifiedResend.status).toBe(204);
    expect(sentMails).toHaveLength(1); // 已验证账号不发码

    const cooling = await app.request(
      '/api/auth/verify-email/code',
      jsonInit({ email: 'unknown@example.com' }),
    );
    expect(cooling.status).toBe(429);
    expect(Number(cooling.headers.get('retry-after'))).toBeGreaterThan(0);

    clock += 61_000;
    const afterCool = await app.request(
      '/api/auth/verify-email/code',
      jsonInit({ email: 'unknown@example.com' }),
    );
    expect(afterCool.status).toBe(204);
    expect(sentMails).toHaveLength(2);

    // 同一邮箱 15 分钟内已发 3 次（首次 + 冷却期间的拦截计入 + 冷却后一次）→ 再发 429
    clock += 61_000;
    const limited = await app.request(
      '/api/auth/verify-email/code',
      jsonInit({ email: 'unknown@example.com' }),
    );
    expect(limited.status).toBe(429);
  });

  it('发送验证码 SMTP 失败仍 204（防枚举），指标记 failed；不依赖 SMTP 时注册仍可完成', async () => {
    const metrics = createMetrics({ defaultMetrics: false });
    const metered = buildApp({ metrics });
    const ok = await metered.request(
      '/api/auth/verify-email/code',
      jsonInit({ email: 'metric@example.com' }),
    );
    expect(ok.status).toBe(204);
    expect(sentMails).toHaveLength(1);

    mailError = new Error('SMTP down');
    const failed = await metered.request(
      '/api/auth/verify-email/code',
      jsonInit({ email: 'metric2@example.com' }),
    );
    expect(failed.status).toBe(204);
    const { body } = await metrics.render();
    expect(body).toContain('shuttermap_mail_sent_total{type="verify",result="sent"} 1');
    expect(body).toContain('shuttermap_mail_sent_total{type="verify",result="failed"} 1');

    // 注册本身不再发邮件：即便 mailer 不可用，持有效验证码仍可注册成功
    const code = extractCode(sentMails[0].text);
    const localNoMailer = buildApp({ mailer: { kind: 'disabled', async send() { throw new Error('no mailer'); } } });
    const reg = await localNoMailer.request(
      '/api/auth/register',
      jsonWithIp(
        { email: 'metric@example.com', password: 'password123', username: 'metricuser', code },
        '10.7.0.1',
      ),
    );
    expect(reg.status).toBe(201);
  });

  it('存量未验证会话：仅可访问 me / logout，其他受保护接口 403 EMAIL_NOT_VERIFIED', async () => {
    const row = await createUser(db, {
      email: 'legacy-session@example.com',
      username: 'legacysession',
      password: 'password123',
    });
    const session = createSession(db, row.id, 30);
    const cookie = `sm_session=${session.token}`;

    const spots = await app.request('/api/spots', { headers: { cookie } });
    expect(spots.status).toBe(403);
    expect(await spots.json()).toEqual({ error: '请先完成邮箱验证', code: 'EMAIL_NOT_VERIFIED' });

    const me = await app.request('/api/auth/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(((await me.json()) as UserDTO).emailVerified).toBe(false);

    const out = await app.request('/api/auth/logout', {
      method: 'POST',
      headers: { cookie, origin: 'http://localhost' },
    });
    expect(out.status).toBe(204);
    const after = await app.request('/api/auth/me', { headers: { cookie } });
    expect(after.status).toBe(401);
  });
});

describe('自助找回密码（保留链接）', () => {
  it('忘记密码防枚举；重置成功改密、吊销全部会话、旧密码失效、token 一次性', async () => {
    const client = await registerUser(app, db, {
      email: 'reset@example.com',
      username: 'resetuser',
    });

    const unknown = await app.request(
      '/api/auth/forgot-password',
      jsonInit({ email: 'nobody@example.com' }),
    );
    expect(unknown.status).toBe(204);
    expect(sentMails).toHaveLength(0);

    const known = await app.request(
      '/api/auth/forgot-password',
      jsonInit({ email: 'reset@example.com' }),
    );
    expect(known.status).toBe(204);
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0].to).toBe('reset@example.com');
    expect(sentMails[0].subject).toContain('重置');
    expect(sentMails[0].text).toContain('https://shuttermap.test/reset-password?token=');
    const token = /reset-password\?token=([A-Za-z0-9_-]+)/.exec(sentMails[0].text)![1];

    const reset = await app.request(
      '/api/auth/reset-password',
      jsonInit({ token, newPassword: 'newpassword456' }),
    );
    expect(reset.status).toBe(204);

    const me = await app.request('/api/auth/me', { headers: { cookie: client.cookie } });
    expect(me.status).toBe(401);

    const oldLogin = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'reset@example.com', password: 'password123' }),
    );
    expect(oldLogin.status).toBe(401);
    const newLogin = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'reset@example.com', password: 'newpassword456' }),
    );
    expect(newLogin.status).toBe(200);

    const reused = await app.request(
      '/api/auth/reset-password',
      jsonInit({ token, newPassword: 'anotherpassword789' }),
    );
    expect(reused.status).toBe(400);
    expect(await reused.json()).toEqual({ error: '重置链接无效或已过期' });
  });

  it('重置令牌过期 → 400；通过邮件重置也可完成存量未验证账号的验证', async () => {
    const createRes = await createUser(db, {
      email: 'legacyreset@example.com',
      username: 'legacyreset',
      password: 'password123',
    });
    const forgot = await app.request(
      '/api/auth/forgot-password',
      jsonInit({ email: 'legacyreset@example.com' }),
    );
    expect(forgot.status).toBe(204);
    const token1 = /reset-password\?token=([A-Za-z0-9_-]+)/.exec(sentMails[0].text)![1];
    db.prepare('UPDATE email_tokens SET expires_at = ? WHERE user_id = ?').run(
      new Date(Date.now() - 1000).toISOString(),
      createRes.id,
    );
    const expired = await app.request(
      '/api/auth/reset-password',
      jsonInit({ token: token1, newPassword: 'newpassword456' }),
    );
    expect(expired.status).toBe(400);

    const forgot2 = await app.request(
      '/api/auth/forgot-password',
      jsonInit({ email: 'legacyreset@example.com' }),
    );
    expect(forgot2.status).toBe(204);
    const token2 = /reset-password\?token=([A-Za-z0-9_-]+)/.exec(sentMails[1].text)![1];
    const ok = await app.request(
      '/api/auth/reset-password',
      jsonInit({ token: token2, newPassword: 'newpassword456' }),
    );
    expect(ok.status).toBe(204);

    const login = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'legacyreset@example.com', password: 'newpassword456' }),
    );
    expect(login.status).toBe(200);
    expect(((await login.json()) as UserDTO).emailVerified).toBe(true);
  });

  it('忘记密码按邮箱限流：同一邮箱 15 分钟内第 4 次 → 429', async () => {
    await registerUser(app, db, { email: 'ratelimit@example.com', username: 'ratelimit' });
    for (let i = 0; i < 3; i++) {
      const res = await app.request(
        '/api/auth/forgot-password',
        jsonInit({ email: 'ratelimit@example.com' }),
      );
      expect(res.status).toBe(204);
    }
    const limited = await app.request(
      '/api/auth/forgot-password',
      jsonInit({ email: 'ratelimit@example.com' }),
    );
    expect(limited.status).toBe(429);
  });
});

describe('登录后修改邮箱（新邮箱确认链接保留）', () => {
  it('校验当前密码/同邮箱/已占用；确认后邮箱生效且吊销全部会话', async () => {
    const client = await registerUser(app, db, {
      email: 'old@example.com',
      username: 'mailuser',
    });
    await registerUser(app, db, { email: 'taken@example.com', username: 'takenuser' });

    const wrongPwd = await client.json('/api/auth/email-change', {
      newEmail: 'new@example.com',
      currentPassword: 'bad-password',
    });
    expect(wrongPwd.status).toBe(401);
    expect(await wrongPwd.json()).toEqual({ error: '当前密码错误' });

    const same = await client.json('/api/auth/email-change', {
      newEmail: 'OLD@example.com',
      currentPassword: 'password123',
    });
    expect(same.status).toBe(400);
    expect(await same.json()).toEqual({ error: '新邮箱与当前邮箱相同' });

    const occupied = await client.json('/api/auth/email-change', {
      newEmail: 'taken@example.com',
      currentPassword: 'password123',
    });
    expect(occupied.status).toBe(409);
    expect(await occupied.json()).toEqual({ error: '该邮箱已被使用' });

    const ok = await client.json('/api/auth/email-change', {
      newEmail: 'New@Example.com',
      currentPassword: 'password123',
    });
    expect(ok.status).toBe(204);
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0].to).toBe('new@example.com');
    expect(sentMails[0].text).toContain('https://shuttermap.test/confirm-email?token=');
    const token = /confirm-email\?token=([A-Za-z0-9_-]+)/.exec(sentMails[0].text)![1];

    const confirm = await app.request('/api/auth/email-change/confirm', jsonInit({ token }));
    expect(confirm.status).toBe(204);

    const me = await app.request('/api/auth/me', { headers: { cookie: client.cookie } });
    expect(me.status).toBe(401);

    const oldLogin = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'old@example.com', password: 'password123' }),
    );
    expect(oldLogin.status).toBe(401);
    const newLogin = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'new@example.com', password: 'password123' }),
    );
    expect(newLogin.status).toBe(200);
    const user = (await newLogin.json()) as UserDTO;
    expect(user.email).toBe('new@example.com');
    expect(user.emailVerified).toBe(true);

    const reused = await app.request('/api/auth/email-change/confirm', jsonInit({ token }));
    expect(reused.status).toBe(400);
  });

  it('确认链接过期 400；确认时新邮箱被占用 409；发信失败 503 并撤销令牌', async () => {
    const client = await registerUser(app, db, {
      email: 'expirechange@example.com',
      username: 'expirechange',
    });

    await client.json('/api/auth/email-change', {
      newEmail: 'expired-new@example.com',
      currentPassword: 'password123',
    });
    const token1 = /confirm-email\?token=([A-Za-z0-9_-]+)/.exec(sentMails[sentMails.length - 1].text)![1];
    db.prepare('UPDATE email_tokens SET expires_at = ?').run(
      new Date(Date.now() - 1000).toISOString(),
    );
    const expired = await app.request('/api/auth/email-change/confirm', jsonInit({ token: token1 }));
    expect(expired.status).toBe(400);
    expect(await expired.json()).toEqual({ error: '确认链接无效或已过期' });

    const ok2 = await client.json('/api/auth/email-change', {
      newEmail: 'race@example.com',
      currentPassword: 'password123',
    });
    expect(ok2.status).toBe(204);
    const token2 = /confirm-email\?token=([A-Za-z0-9_-]+)/.exec(sentMails[sentMails.length - 1].text)![1];
    const other = await createUser(db, {
      email: 'race@example.com',
      username: 'raceuser',
      password: 'password123',
    });
    markEmailVerified(db, other.id);
    const conflict = await app.request('/api/auth/email-change/confirm', jsonInit({ token: token2 }));
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: '该邮箱已被使用，请重新申请修改邮箱' });

    mailError = new Error('SMTP down');
    const failed = await client.json('/api/auth/email-change', {
      newEmail: 'failmail@example.com',
      currentPassword: 'password123',
    });
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ error: '确认邮件发送失败，请稍后重试' });
    const pending = (
      db
        .prepare("SELECT COUNT(*) AS n FROM email_tokens WHERE purpose = 'change_email'")
        .get() as { n: number }
    ).n;
    expect(pending).toBe(0);
  });

  it('未登录访问 email-change → 401；修改邮箱按用户限流（第 6 次/小时 → 429）', async () => {
    const unauth = await app.request(
      '/api/auth/email-change',
      jsonInit({ newEmail: 'x@example.com', currentPassword: 'password123' }),
    );
    expect(unauth.status).toBe(401);

    mailError = null;
    const client = await registerUser(app, db, {
      email: 'changelimit@example.com',
      username: 'changelimit',
    });
    for (let i = 0; i < 5; i++) {
      const res = await client.json('/api/auth/email-change', {
        newEmail: `limit${i}@example.com`,
        currentPassword: 'password123',
      });
      expect(res.status).toBe(204);
    }
    const limited = await client.json('/api/auth/email-change', {
      newEmail: 'limit5@example.com',
      currentPassword: 'password123',
    });
    expect(limited.status).toBe(429);
  });
});

describe('管理员 CLI 服务与邮箱验证开关（本地免验证模式）', () => {
  it('verifyUserEmailByAdmin：标记已验证、清理验证码；重复调用幂等；未知邮箱返回 null', async () => {
    const row = await createUser(db, {
      email: 'cli@example.com',
      username: 'cliuser',
      password: 'password123',
    });
    await sendCodeFor(app, 'cli@example.com');
    expect(
      (db.prepare('SELECT COUNT(*) AS n FROM email_codes WHERE email = ?').get('cli@example.com') as { n: number }).n,
    ).toBe(1);
    const result = verifyUserEmailByAdmin(db, 'cli@example.com');
    expect(result?.alreadyVerified).toBe(false);
    const updated = findUserByEmail(db, 'cli@example.com');
    expect(updated?.email_verified_at).not.toBeNull();
    expect(
      (db.prepare('SELECT COUNT(*) AS n FROM email_codes WHERE email = ?').get('cli@example.com') as { n: number }).n,
    ).toBe(0);
    expect(
      (db.prepare('SELECT COUNT(*) AS n FROM email_tokens WHERE user_id = ?').get(row.id) as { n: number }).n,
    ).toBe(0);
    expect(verifyUserEmailByAdmin(db, 'cli@example.com')?.alreadyVerified).toBe(true);
    expect(verifyUserEmailByAdmin(db, 'nobody@example.com')).toBeNull();
  });

  it('关闭开关：注册不需要验证码、直接 201 + 会话、不发信；获取验证码接口不发信', async () => {
    const localApp = buildApp({ emailVerificationRequired: false, mailer: undefined });
    const res = await localApp.request(
      '/api/auth/register',
      jsonInit({ email: 'local@example.com', password: 'password123', username: 'localuser' }),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as UserDTO;
    expect(body.emailVerified).toBe(true);
    const cookie = extractSessionCookie(res);
    expect(sentMails).toHaveLength(0);
    const me = await localApp.request('/api/auth/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(((await me.json()) as UserDTO).emailVerified).toBe(true);
    const codes = db.prepare('SELECT COUNT(*) AS n FROM email_codes').get() as { n: number };
    expect(codes.n).toBe(0);
    const login = await localApp.request(
      '/api/auth/login',
      jsonInit({ email: 'local@example.com', password: 'password123' }),
    );
    expect(login.status).toBe(200);
    const sendCode = await localApp.request(
      '/api/auth/verify-email/code',
      jsonInit({ email: 'local@example.com' }),
    );
    expect(sendCode.status).toBe(204);
    expect(sentMails).toHaveLength(0);
  });

  it('关闭开关：已有未验证账号可正常登录并访问受保护接口；/api/config 下发 false', async () => {
    const localApp = buildApp({ emailVerificationRequired: false });
    const row = await createUser(db, {
      email: 'legacy-local@example.com',
      username: 'legacylocal',
      password: 'password123',
    });
    const login = await localApp.request(
      '/api/auth/login',
      jsonInit({ email: 'legacy-local@example.com', password: 'password123' }),
    );
    expect(login.status).toBe(200);
    const user = (await login.json()) as UserDTO;
    expect(user.emailVerified).toBe(true); // 免验证模式下对外统一视为已验证（DB 仍 NULL）
    const cookie = extractSessionCookie(login);
    const spots = await localApp.request('/api/spots', { headers: { cookie } });
    expect(spots.status).toBe(200);
    const cfg = await localApp.request('/api/config');
    expect(((await cfg.json()) as { emailVerificationRequired: boolean }).emailVerificationRequired).toBe(
      false,
    );
    expect(row.email_verified_at).toBeNull();
  });

  it('关闭开关：存量未验证会话也可访问受保护接口（中间件跳过门禁）', async () => {
    const localApp = buildApp({ emailVerificationRequired: false });
    const row = await createUser(db, {
      email: 'legacy-session@example.com',
      username: 'legacysession',
      password: 'password123',
    });
    const session = createSession(db, row.id, 30);
    const cookie = `sm_session=${session.token}`;
    const spots = await localApp.request('/api/spots', { headers: { cookie } });
    expect(spots.status).toBe(200);
    const me = await localApp.request('/api/auth/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(((await me.json()) as UserDTO).emailVerified).toBe(true);
  });

  it('resolveEmailVerificationRequired：本地非生产默认关闭、生产默认开启、显式环境变量优先', () => {
    expect(resolveEmailVerificationRequired({})).toBe(false);
    expect(resolveEmailVerificationRequired({ NODE_ENV: 'development' })).toBe(false);
    expect(resolveEmailVerificationRequired({ NODE_ENV: 'production' })).toBe(true);
    expect(
      resolveEmailVerificationRequired({
        NODE_ENV: 'development',
        SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED: 'true',
      }),
    ).toBe(true);
    expect(
      resolveEmailVerificationRequired({
        NODE_ENV: 'production',
        SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED: 'false',
      }),
    ).toBe(false);
  });

  it('TestClient 类型稳定性（已登录用户 emailVerified=true）', async () => {
    const client: TestClient = await registerUser(app, db);
    expect(client.user.emailVerified).toBe(true);
  });
});
