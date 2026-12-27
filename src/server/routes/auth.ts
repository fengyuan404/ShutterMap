import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import {
  EMAIL_NOT_VERIFIED_CODE,
  EmailChangeInput,
  EmailOnlyInput,
  EmailTokenInput,
  LoginInput,
  PasswordChangeInput,
  RegisterInput,
  ResetPasswordInput,
} from '../../shared/api';
import type { AppDeps } from '../mappers';
import { badRequest } from '../http';
import { getCookieSecure, getEmailVerificationRequired, getSessionDays } from '../services/auth';
import type { ApiContext, ApiEnv } from '../services/auth';
import { hashPassword, verifyPassword } from '../services/password';
import { createRateLimiter, getClientIp } from '../services/rateLimit';
import {
  createSession,
  deleteSession,
  deleteSessionsForUser,
  SESSION_COOKIE,
} from '../services/session';
import {
  createUser,
  findUserByEmail,
  findUserById,
  findUserByUsername,
  markEmailVerified,
  normalizeEmail,
  normalizeUsername,
  toUserDTO,
} from '../services/users';
import {
  confirmEmailChangeByToken,
  issueEmailChangeToken,
  issuePasswordResetToken,
  issueVerificationToken,
  resetPasswordByToken,
  verifyEmailByToken,
} from '../services/emailAuth';
import { revokeEmailToken } from '../services/emailTokens';
import {
  buildActionUrl,
  buildChangeEmailMessage,
  buildResetPasswordMessage,
  buildVerifyEmailMessage,
} from '../services/emailMessages';
import { disabledMailer, MailNotConfiguredError } from '../services/mailer';
import type { MailMessage } from '../services/mailer';
import type { MailMetricType } from '../services/metrics';

const REGISTER_RULE = { limit: 5, windowMs: 60 * 60 * 1000 };
const LOGIN_RULE = { limit: 10, windowMs: 15 * 60 * 1000 };
const FORGOT_PASSWORD_IP_RULE = { limit: 5, windowMs: 15 * 60 * 1000 };
const FORGOT_PASSWORD_EMAIL_RULE = { limit: 3, windowMs: 15 * 60 * 1000 };
const RESEND_VERIFY_IP_RULE = { limit: 5, windowMs: 15 * 60 * 1000 };
const RESEND_VERIFY_EMAIL_RULE = { limit: 3, windowMs: 15 * 60 * 1000 };
const RESEND_VERIFY_COOLDOWN_RULE = { limit: 1, windowMs: 60 * 1000 };
const VERIFY_EMAIL_RULE = { limit: 20, windowMs: 15 * 60 * 1000 };
const RESET_PASSWORD_RULE = { limit: 10, windowMs: 15 * 60 * 1000 };
const EMAIL_CHANGE_RULE = { limit: 5, windowMs: 60 * 60 * 1000 };
const EMAIL_CHANGE_CONFIRM_RULE = { limit: 20, windowMs: 15 * 60 * 1000 };

const VERIFY_EMAIL_TTL_HOURS = 24;
const RESET_PASSWORD_TTL_MINUTES = 30;
const CHANGE_EMAIL_TTL_HOURS = 24;

function setSessionCookie(c: ApiContext, token: string, deps: AppDeps): void {
  const days = getSessionDays(deps);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    secure: getCookieSecure(deps),
    maxAge: Math.floor(days * 24 * 60 * 60),
  });
}

function tooManyRequests(c: ApiContext, retryAfterSeconds: number): Response {
  c.header('Retry-After', String(retryAfterSeconds));
  return c.json({ error: '请求过于频繁，请稍后再试' }, 429);
}

function getPublicUrl(deps: AppDeps): string {
  return deps.publicUrl?.trim() || 'http://localhost:5173';
}

/** 发送事务性邮件并打点；失败时记录日志（不含令牌）并原样抛出，由调用方决定回滚或吞掉 */
async function sendTrackedMail(
  deps: AppDeps,
  type: MailMetricType,
  message: MailMessage,
): Promise<void> {
  const mailer = deps.mailer ?? disabledMailer;
  try {
    await mailer.send(message);
    deps.metrics?.recordMail?.(type, 'sent');
  } catch (err) {
    const notConfigured = err instanceof MailNotConfiguredError;
    deps.metrics?.recordMail?.(type, notConfigured ? 'not_configured' : 'failed');
    console.error(
      `[mail] ${type} 邮件发送失败：${err instanceof Error ? err.message : String(err)}`,
    );
    throw err;
  }
}

export function authRoutes(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono<ApiEnv>();
  const limiter = deps.rateLimiter ?? createRateLimiter();

  // POST /api/auth/register —— 开放注册；强制邮箱验证（Phase 3B）：不建会话，先发验证邮件
  app.post('/auth/register', async (c) => {
    const rl = limiter.check(`register:${getClientIp(c)}`, REGISTER_RULE);
    if (!rl.allowed) return tooManyRequests(c, rl.retryAfterSeconds);

    const body = await c.req.json().catch(() => null);
    const parsed = RegisterInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);

    const email = normalizeEmail(parsed.data.email);
    const username = normalizeUsername(parsed.data.username);
    if (findUserByEmail(db, email)) return c.json({ error: '该邮箱已被注册' }, 409);
    if (findUserByUsername(db, username)) return c.json({ error: '该用户名已被使用' }, 409);

    let userRow;
    try {
      userRow = await createUser(db, { email, username, password: parsed.data.password });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('users.email')) return c.json({ error: '该邮箱已被注册' }, 409);
      if (msg.includes('users.username')) return c.json({ error: '该用户名已被使用' }, 409);
      throw err;
    }

    // 本地开发 / 显式关闭邮箱验证开关：注册即标记已验证并建立会话（Phase 1 行为），不发验证邮件
    if (!getEmailVerificationRequired(deps)) {
      markEmailVerified(db, userRow.id);
      const verifiedRow = findUserById(db, userRow.id) ?? userRow;
      const session = createSession(db, userRow.id, getSessionDays(deps));
      setSessionCookie(c, session.token, deps);
      return c.json(toUserDTO(verifiedRow), 201);
    }

    const { token } = issueVerificationToken(db, userRow.id);
    const url = buildActionUrl(getPublicUrl(deps), '/verify-email', token);
    try {
      await sendTrackedMail(
        deps,
        'verify',
        buildVerifyEmailMessage({
          to: email,
          username: userRow.username,
          url,
          ttlHours: VERIFY_EMAIL_TTL_HOURS,
        }),
      );
    } catch (err) {
      // 验证邮件发不出去则不留下无法激活的账号：回滚刚创建的用户（email_tokens 随 FK 级联删除）
      db.prepare('DELETE FROM users WHERE id = ?').run(userRow.id);
      if (err instanceof MailNotConfiguredError) {
        return c.json({ error: '邮件服务未配置，暂时无法注册，请联系管理员' }, 503);
      }
      return c.json({ error: '验证邮件发送失败，请稍后重试' }, 503);
    }

    return c.json(toUserDTO(userRow), 201);
  });

  // POST /api/auth/login —— 登录标识为邮箱；失败统一文案，避免账号枚举；未验证邮箱 403
  app.post('/auth/login', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = LoginInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);

    const email = normalizeEmail(parsed.data.email);
    const rl = limiter.check(`login:${getClientIp(c)}:${email}`, LOGIN_RULE);
    if (!rl.allowed) return tooManyRequests(c, rl.retryAfterSeconds);

    const user = findUserByEmail(db, email);
    if (!user || !(await verifyPassword(parsed.data.password, user.password_hash))) {
      return c.json({ error: '邮箱或密码错误' }, 401);
    }
    if (getEmailVerificationRequired(deps) && user.email_verified_at === null) {
      return c.json(
        { error: '请先完成邮箱验证后再登录', code: EMAIL_NOT_VERIFIED_CODE },
        403,
      );
    }

    const session = createSession(db, user.id, getSessionDays(deps));
    setSessionCookie(c, session.token, deps);
    const dto = toUserDTO(user);
    if (!getEmailVerificationRequired(deps)) dto.emailVerified = true;
    return c.json(dto);
  });

  // POST /api/auth/logout —— 删除当前会话并清 cookie（公开：未验证/失效会话也可幂等退出）
  app.post('/auth/logout', (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) deleteSession(db, token);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.body(null, 204);
  });

  // GET /api/auth/me —— 当前登录用户（未验证存量会话也可访问，返回 emailVerified:false）
  app.get('/auth/me', (c) => c.json(c.get('user')));

  // POST /api/auth/verify-email —— 消费验证令牌（前端深链页面 JS 发起，GET 链接不直接消费）
  app.post('/auth/verify-email', async (c) => {
    const rl = limiter.check(`verify-email:${getClientIp(c)}`, VERIFY_EMAIL_RULE);
    if (!rl.allowed) return tooManyRequests(c, rl.retryAfterSeconds);

    const body = await c.req.json().catch(() => null);
    const parsed = EmailTokenInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);

    const user = verifyEmailByToken(db, parsed.data.token);
    if (!user) return c.json({ error: '验证链接无效或已过期' }, 400);
    return c.body(null, 204);
  });

  // POST /api/auth/verify-email/resend —— 重发验证邮件；始终 204（防枚举）
  app.post('/auth/verify-email/resend', async (c) => {
    const rlIp = limiter.check(`resend-verify-ip:${getClientIp(c)}`, RESEND_VERIFY_IP_RULE);
    if (!rlIp.allowed) return tooManyRequests(c, rlIp.retryAfterSeconds);

    const body = await c.req.json().catch(() => null);
    const parsed = EmailOnlyInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);

    const email = normalizeEmail(parsed.data.email);
    const rlEmail = limiter.check(`resend-verify-email:${email}`, RESEND_VERIFY_EMAIL_RULE);
    if (!rlEmail.allowed) return tooManyRequests(c, rlEmail.retryAfterSeconds);
    const rlCool = limiter.check(`resend-verify-cool:${email}`, RESEND_VERIFY_COOLDOWN_RULE);
    if (!rlCool.allowed) return tooManyRequests(c, rlCool.retryAfterSeconds);

    const user = findUserByEmail(db, email);
    if (user && user.email_verified_at === null) {
      const { token } = issueVerificationToken(db, user.id);
      const url = buildActionUrl(getPublicUrl(deps), '/verify-email', token);
      try {
        await sendTrackedMail(
          deps,
          'verify',
          buildVerifyEmailMessage({
            to: email,
            username: user.username,
            url,
            ttlHours: VERIFY_EMAIL_TTL_HOURS,
          }),
        );
      } catch {
        // 防枚举：发送失败不改变响应（仅日志 + shuttermap_mail_sent_total 指标可见）
      }
    }
    return c.body(null, 204);
  });

  // POST /api/auth/forgot-password —— 发送密码重置邮件；始终 204（防枚举）
  app.post('/auth/forgot-password', async (c) => {
    const rlIp = limiter.check(`forgot-password-ip:${getClientIp(c)}`, FORGOT_PASSWORD_IP_RULE);
    if (!rlIp.allowed) return tooManyRequests(c, rlIp.retryAfterSeconds);

    const body = await c.req.json().catch(() => null);
    const parsed = EmailOnlyInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);

    const email = normalizeEmail(parsed.data.email);
    const rlEmail = limiter.check(`forgot-password-email:${email}`, FORGOT_PASSWORD_EMAIL_RULE);
    if (!rlEmail.allowed) return tooManyRequests(c, rlEmail.retryAfterSeconds);

    const user = findUserByEmail(db, email);
    if (user) {
      const { token } = issuePasswordResetToken(db, user.id);
      const url = buildActionUrl(getPublicUrl(deps), '/reset-password', token);
      try {
        await sendTrackedMail(
          deps,
          'reset',
          buildResetPasswordMessage({
            to: email,
            username: user.username,
            url,
            ttlMinutes: RESET_PASSWORD_TTL_MINUTES,
          }),
        );
      } catch {
        // 防枚举：发送失败不改变响应（仅日志 + 指标可见）
      }
    }
    return c.body(null, 204);
  });

  // POST /api/auth/reset-password —— 消费重置令牌：改密、清 Token、吊销全部会话
  app.post('/auth/reset-password', async (c) => {
    const rl = limiter.check(`reset-password:${getClientIp(c)}`, RESET_PASSWORD_RULE);
    if (!rl.allowed) return tooManyRequests(c, rl.retryAfterSeconds);

    const body = await c.req.json().catch(() => null);
    const parsed = ResetPasswordInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);

    const result = await resetPasswordByToken(db, parsed.data.token, parsed.data.newPassword);
    if (!result.ok) return c.json({ error: '重置链接无效或已过期' }, 400);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.body(null, 204);
  });

  // POST /api/auth/email-change —— 登录后申请修改邮箱：校验当前密码，向新邮箱发确认链接
  app.post('/auth/email-change', async (c) => {
    const current = c.get('user');
    const rl = limiter.check(`email-change:${current.id}`, EMAIL_CHANGE_RULE);
    if (!rl.allowed) return tooManyRequests(c, rl.retryAfterSeconds);

    const body = await c.req.json().catch(() => null);
    const parsed = EmailChangeInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);

    const row = findUserById(db, current.id);
    if (!row) return c.json({ error: '登录已失效，请重新登录' }, 401);
    if (!(await verifyPassword(parsed.data.currentPassword, row.password_hash))) {
      return c.json({ error: '当前密码错误' }, 401);
    }

    const newEmail = normalizeEmail(parsed.data.newEmail);
    if (newEmail === row.email.toLowerCase()) {
      return c.json({ error: '新邮箱与当前邮箱相同' }, 400);
    }
    const existing = findUserByEmail(db, newEmail);
    if (existing && existing.id !== row.id) {
      return c.json({ error: '该邮箱已被使用' }, 409);
    }

    const { token } = issueEmailChangeToken(db, row.id, newEmail);
    const url = buildActionUrl(getPublicUrl(deps), '/confirm-email', token);
    try {
      await sendTrackedMail(
        deps,
        'change_email',
        buildChangeEmailMessage({
          to: newEmail,
          username: row.username,
          newEmail,
          url,
          ttlHours: CHANGE_EMAIL_TTL_HOURS,
        }),
      );
    } catch (err) {
      revokeEmailToken(db, token);
      if (err instanceof MailNotConfiguredError) {
        return c.json({ error: '邮件服务未配置，暂时无法修改邮箱，请联系管理员' }, 503);
      }
      return c.json({ error: '确认邮件发送失败，请稍后重试' }, 503);
    }
    return c.body(null, 204);
  });

  // POST /api/auth/email-change/confirm —— 凭新邮箱确认链接生效；成功后吊销全部会话
  app.post('/auth/email-change/confirm', async (c) => {
    const rl = limiter.check(`email-change-confirm:${getClientIp(c)}`, EMAIL_CHANGE_CONFIRM_RULE);
    if (!rl.allowed) return tooManyRequests(c, rl.retryAfterSeconds);

    const body = await c.req.json().catch(() => null);
    const parsed = EmailTokenInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);

    const result = confirmEmailChangeByToken(db, parsed.data.token);
    if (!result.ok) {
      if (result.reason === 'conflict') {
        return c.json({ error: '该邮箱已被使用，请重新申请修改邮箱' }, 409);
      }
      return c.json({ error: '确认链接无效或已过期' }, 400);
    }
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.body(null, 204);
  });

  // PATCH /api/auth/password —— 校验旧密码；成功后吊销该用户全部会话（需重新登录）
  app.patch('/auth/password', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = PasswordChangeInput.safeParse(body);
    if (!parsed.success) return badRequest(c, parsed.error);

    const current = c.get('user');
    const row = findUserById(db, current.id);
    if (!row || !(await verifyPassword(parsed.data.currentPassword, row.password_hash))) {
      return c.json({ error: '当前密码错误' }, 401);
    }

    const nextHash = await hashPassword(parsed.data.newPassword);
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      nextHash,
      now,
      row.id,
    );
    deleteSessionsForUser(db, row.id);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.body(null, 204);
  });

  return app;
}
