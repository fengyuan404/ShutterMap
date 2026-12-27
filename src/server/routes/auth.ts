import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { LoginInput, PasswordChangeInput, RegisterInput } from '../../shared/api';
import type { AppDeps } from '../mappers';
import { badRequest } from '../http';
import { getCookieSecure, getSessionDays } from '../services/auth';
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
  normalizeEmail,
  normalizeUsername,
  toUserDTO,
} from '../services/users';

const REGISTER_RULE = { limit: 5, windowMs: 60 * 60 * 1000 };
const LOGIN_RULE = { limit: 10, windowMs: 15 * 60 * 1000 };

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

export function authRoutes(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono<ApiEnv>();
  const limiter = deps.rateLimiter ?? createRateLimiter();

  // POST /api/auth/register —— 开放注册；成功即建立会话（Phase 1 不做邮箱验证）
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

    const session = createSession(db, userRow.id, getSessionDays(deps));
    setSessionCookie(c, session.token, deps);
    return c.json(toUserDTO(userRow), 201);
  });

  // POST /api/auth/login —— 登录标识为邮箱；失败统一文案，避免账号枚举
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

    const session = createSession(db, user.id, getSessionDays(deps));
    setSessionCookie(c, session.token, deps);
    return c.json(toUserDTO(user));
  });

  // POST /api/auth/logout —— 删除当前会话并清 cookie
  app.post('/auth/logout', (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) deleteSession(db, token);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.body(null, 204);
  });

  // GET /api/auth/me —— 当前登录用户
  app.get('/auth/me', (c) => c.json(c.get('user')));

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
