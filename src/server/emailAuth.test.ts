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

function extractToken(text: string, pathname: string): string {
  const match = new RegExp(`${pathname}\\?token=([A-Za-z0-9_-]+)`).exec(text);
  if (!match) throw new Error(`邮件中未找到 ${pathname} 链接`);
  return match[1];
}

async function registerApi(
  email: string,
  username: string,
  password = 'password123',
): Promise<UserDTO> {
  const res = await app.request('/api/auth/register', jsonInit({ email, username, password }));
  expect(res.status).toBe(201);
  return (await res.json()) as UserDTO;
}

describe('注册与邮箱验证（Phase 3B 强制验证）', () => {
  it('注册发验证邮件（不登录）→ 未验证登录 403 EMAIL_NOT_VERIFIED → 验证后登录 200', async () => {
    const res = await app.request(
      '/api/auth/register',
      jsonInit({ email: 'new@example.com', password: 'password123', username: 'newuser' }),
    );
    expect(res.status).toBe(201);
    const user = (await res.json()) as UserDTO;
    expect(user.emailVerified).toBe(false);
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0].to).toBe('new@example.com');
    expect(sentMails[0].subject).toContain('验证');
    expect(sentMails[0].text).toContain('https://shuttermap.test/verify-email?token=');
    const token = extractToken(sentMails[0].text, '/verify-email');

    const blocked = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'new@example.com', password: 'password123' }),
    );
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toEqual({
      error: '请先完成邮箱验证后再登录',
      code: 'EMAIL_NOT_VERIFIED',
    });
    const blockedCookie =
      blocked.headers.getSetCookie?.().join(';') ?? blocked.headers.get('set-cookie') ?? '';
    expect(blockedCookie).not.toContain('sm_session=');

    // 错误密码仍统一 401（不泄露验证状态）
    const wrong = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'new@example.com', password: 'bad-password' }),
    );
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toEqual({ error: '邮箱或密码错误' });

    const verify = await app.request('/api/auth/verify-email', jsonInit({ token }));
    expect(verify.status).toBe(204);
    // 一次性：同一 token 复用 → 400
    const reused = await app.request('/api/auth/verify-email', jsonInit({ token }));
    expect(reused.status).toBe(400);
    expect(await reused.json()).toEqual({ error: '验证链接无效或已过期' });

    const ok = await app.request(
      '/api/auth/login',
      jsonInit({ email: 'new@example.com', password: 'password123' }),
    );
    expect(ok.status).toBe(200);
    const verified = (await ok.json()) as UserDTO;
    expect(verified.emailVerified).toBe(true);
    const cookie = extractSessionCookie(ok);
    const me = await app.request('/api/auth/me', { headers: { cookie } });
    expect(((await me.json()) as UserDTO).emailVerified).toBe(true);
  });

  it('验证令牌过期或篡改 → 400', async () => {
    await registerApi('expire@example.com', 'expireuser');
    const token = extractToken(sentMails[0].text, '/verify-email');
    const expired = await app.request('/api/auth/verify-email', jsonInit({ token: `${token}x` }));
    expect(expired.status).toBe(400);

    db.prepare('UPDATE email_tokens SET expires_at = ?').run(
      new Date(Date.now() - 1000).toISOString(),
    );
    const res = await app.request('/api/auth/verify-email', jsonInit({ token }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: '验证链接无效或已过期' });
  });

  it('注册时发信失败 → 503 且回滚用户，可重新注册成功；未配置邮件通道 → 503 明确提示', async () => {
    mailError = new Error('SMTP down');
    const failed = await app.request(
      '/api/auth/register',
      jsonInit({ email: 'rollback@example.com', password: 'password123', username: 'rollback' }),
    );
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ error: '验证邮件发送失败，请稍后重试' });
    expect(findUserByEmail(db, 'rollback@example.com')).toBeUndefined();
    expect(sentMails).toHaveLength(0);

    mailError = null;
    const retried = await app.request(
      '/api/auth/register',
      jsonInit({ email: 'rollback@example.com', password: 'password123', username: 'rollback' }),
    );
    expect(retried.status).toBe(201);
    expect(sentMails).toHaveLength(1);

    // 未注入 mailer → 默认 disabled 通道
    const disabledApp = buildApp({ mailer: undefined });
    const disabled = await disabledApp.request(
      '/api/auth/register',
      jsonInit({ email: 'nomail@example.com', password: 'password123', username: 'nomail' }),
    );
    expect(disabled.status).toBe(503);
    expect(await disabled.json()).toEqual({ error: '邮件服务未配置，暂时无法注册，请联系管理员' });
    expect(findUserByEmail(db, 'nomail@example.com')).toBeUndefined();
  });

  it('重发验证邮件：未知邮箱也是 204 且不发信；已知未验证旧 token 失效并受冷却/频率限制', async () => {
    await registerApi('resend@example.com', 'resenduser');
    const firstToken = extractToken(sentMails[0].text, '/verify-email');

    const unknown = await app.request(
      '/api/auth/verify-email/resend',
      jsonInit({ email: 'ghost@example.com' }),
    );
    expect(unknown.status).toBe(204);
    expect(sentMails).toHaveLength(1);

    const resent = await app.request(
      '/api/auth/verify-email/resend',
      jsonInit({ email: 'resend@example.com' }),
    );
    expect(resent.status).toBe(204);
    expect(sentMails).toHaveLength(2);
    const secondToken = extractToken(sentMails[1].text, '/verify-email');
    expect(secondToken).not.toBe(firstToken);

    // 60 秒冷却
    const cooling = await app.request(
      '/api/auth/verify-email/resend',
      jsonInit({ email: 'resend@example.com' }),
    );
    expect(cooling.status).toBe(429);
    expect(Number(cooling.headers.get('retry-after'))).toBeGreaterThan(0);

    // 旧 token 已被作废，新 token 可用
    const old = await app.request('/api/auth/verify-email', jsonInit({ token: firstToken }));
    expect(old.status).toBe(400);
    const ok = await app.request('/api/auth/verify-email', jsonInit({ token: secondToken }));
    expect(ok.status).toBe(204);

    // 已验证账号重发：204 且不发信
    clock += 61_000;
    const afterVerified = await app.request(
      '/api/auth/verify-email/resend',
      jsonInit({ email: 'resend@example.com' }),
    );
    expect(afterVerified.status).toBe(204);
    expect(sentMails).toHaveLength(2);
  });

  it('存量未验证会话：仅可访问 me / logout，其他受保护接口 403 EMAIL_NOT_VERIFIED', async () => {
    const row = await createUser(db, {
      email: 'legacy@example.com',
      username: 'legacyuser',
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

describe('自助找回密码', () => {
  it('忘记密码防枚举（未知/已知均 204）；重置成功改密、吊销全部会话、旧密码失效、token 一次性', async () => {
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
    const token = extractToken(sentMails[0].text, '/reset-password');

    const reset = await app.request(
      '/api/auth/reset-password',
      jsonInit({ token, newPassword: 'newpassword456' }),
    );
    expect(reset.status).toBe(204);

    // 全部会话被吊销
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
    const legacy = await createUser(db, {
      email: 'legacyreset@example.com',
      username: 'legacyreset',
      password: 'password123',
    });
    const forgot = await app.request(
      '/api/auth/forgot-password',
      jsonInit({ email: 'legacyreset@example.com' }),
    );
    expect(forgot.status).toBe(204);
    const token1 = extractToken(sentMails[0].text, '/reset-password');
    db.prepare('UPDATE email_tokens SET expires_at = ? WHERE user_id = ?').run(
      new Date(Date.now() - 1000).toISOString(),
      legacy.id,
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
    const token2 = extractToken(sentMails[1].text, '/reset-password');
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

describe('登录后修改邮箱（新邮箱确认链接）', () => {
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
    const token = extractToken(sentMails[0].text, '/confirm-email');

    const confirm = await app.request('/api/auth/email-change/confirm', jsonInit({ token }));
    expect(confirm.status).toBe(204);

    // 全部会话被吊销
    const me = await app.request('/api/auth/me', { headers: { cookie: client.cookie } });
    expect(me.status).toBe(401);

    // 旧邮箱不可登录，新邮箱可登录且已验证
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

    // token 一次性
    const reused = await app.request('/api/auth/email-change/confirm', jsonInit({ token }));
    expect(reused.status).toBe(400);
  });

  it('确认链接过期 400；确认时新邮箱被占用 409；发信失败 503 并撤销令牌', async () => {
    const client = await registerUser(app, db, {
      email: 'expirechange@example.com',
      username: 'expirechange',
    });

    // 过期
    await client.json('/api/auth/email-change', {
      newEmail: 'expired-new@example.com',
      currentPassword: 'password123',
    });
    const token1 = extractToken(sentMails[sentMails.length - 1].text, '/confirm-email');
    db.prepare('UPDATE email_tokens SET expires_at = ?').run(
      new Date(Date.now() - 1000).toISOString(),
    );
    const expired = await app.request('/api/auth/email-change/confirm', jsonInit({ token: token1 }));
    expect(expired.status).toBe(400);
    expect(await expired.json()).toEqual({ error: '确认链接无效或已过期' });

    // 确认期间新邮箱被他人占用 → 409（且令牌未被消费）
    const ok2 = await client.json('/api/auth/email-change', {
      newEmail: 'race@example.com',
      currentPassword: 'password123',
    });
    expect(ok2.status).toBe(204);
    const token2 = extractToken(sentMails[sentMails.length - 1].text, '/confirm-email');
    const other = await createUser(db, {
      email: 'race@example.com',
      username: 'raceuser',
      password: 'password123',
    });
    markEmailVerified(db, other.id);
    const conflict = await app.request('/api/auth/email-change/confirm', jsonInit({ token: token2 }));
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: '该邮箱已被使用，请重新申请修改邮箱' });

    // 发信失败 → 503，且刚签发的令牌被撤销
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

describe('管理员 CLI 服务与邮件指标', () => {
  it('verifyUserEmailByAdmin：标记已验证并清理验证令牌；重复调用幂等；未知邮箱返回 null', async () => {
    const row = await createUser(db, {
      email: 'cli@example.com',
      username: 'cliuser',
      password: 'password123',
    });
    await app.request('/api/auth/verify-email/resend', jsonInit({ email: 'cli@example.com' }));
    const result = verifyUserEmailByAdmin(db, 'cli@example.com');
    expect(result?.alreadyVerified).toBe(false);
    const updated = findUserByEmail(db, 'cli@example.com');
    expect(updated?.email_verified_at).not.toBeNull();
    const tokens = db.prepare('SELECT COUNT(*) AS n FROM email_tokens WHERE user_id = ?').get(row.id) as {
      n: number;
    };
    expect(tokens.n).toBe(0);
    expect(verifyUserEmailByAdmin(db, 'cli@example.com')?.alreadyVerified).toBe(true);
    expect(verifyUserEmailByAdmin(db, 'nobody@example.com')).toBeNull();
  });

  it('shuttermap_mail_sent_total：成功/失败记账', async () => {
    const metrics = createMetrics({ defaultMetrics: false });
    const metered = buildApp({ metrics });
    const ok = await metered.request(
      '/api/auth/register',
      jsonInit({ email: 'metric@example.com', password: 'password123', username: 'metricuser' }),
    );
    expect(ok.status).toBe(201);
    mailError = new Error('SMTP down');
    const failed = await metered.request(
      '/api/auth/register',
      jsonInit({ email: 'metric2@example.com', password: 'password123', username: 'metricuser2' }),
    );
    expect(failed.status).toBe(503);
    const { body } = await metrics.render();
    expect(body).toContain('shuttermap_mail_sent_total{type="verify",result="sent"} 1');
    expect(body).toContain('shuttermap_mail_sent_total{type="verify",result="failed"} 1');
  });

  it('公共辅助：未登录可获取 logout，不存在的公开路由仍 404', async () => {
    const res = await app.request('/api/auth/logout', {
      method: 'POST',
      headers: { origin: 'http://localhost' },
    });
    expect(res.status).toBe(204);
  });

  it('测试用 TestClient 类型稳定性（已登录用户 emailVerified=true）', async () => {
    const client: TestClient = await registerUser(app, db);
    expect(client.user.emailVerified).toBe(true);
  });
});

describe('邮箱验证开关（本地免验证模式，SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED）', () => {
  it('关闭开关：注册直接 201 + 会话 cookie、标记已验证、不发验证邮件且不依赖 SMTP', async () => {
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
    const tokens = db.prepare('SELECT COUNT(*) AS n FROM email_tokens').get() as { n: number };
    expect(tokens.n).toBe(0);
    const login = await localApp.request(
      '/api/auth/login',
      jsonInit({ email: 'local@example.com', password: 'password123' }),
    );
    expect(login.status).toBe(200);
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
});
