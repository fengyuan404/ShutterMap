/**
 * 认证中间件与安全设置读取（Phase 1，ADR 0001/0004）。
 * 公开端点仅 config / health / register / login；其余 /api/* 必须携带有效会话 cookie。
 */
import { createMiddleware } from 'hono/factory';
import type { MiddlewareHandler } from 'hono';
import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import type { UserDTO } from '../../shared/api';
import type { AppDeps } from '../mappers';
import { getSession, SESSION_COOKIE, touchSession, DEFAULT_SESSION_DAYS, DEFAULT_TRASH_KEEP_PER_USER } from './session';
import { findUserById, toUserDTO } from './users';

/** Hono 上下文变量：认证中间件写入当前用户 */
export interface ApiEnv {
  Variables: {
    user: UserDTO;
    sessionTokenHash: string;
  };
}

export type ApiContext = Context<ApiEnv>;

/** 无需登录的公开路由（精确 method + path） */
export const PUBLIC_ROUTES = new Set([
  'GET /api/config',
  'GET /api/health',
  'POST /api/auth/register',
  'POST /api/auth/login',
]);

export function getSessionDays(deps: AppDeps): number {
  const v = deps.sessionDays ?? DEFAULT_SESSION_DAYS;
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_SESSION_DAYS;
}

export function getTrashKeepPerUser(deps: AppDeps): number {
  const v = deps.trashKeepPerUser ?? DEFAULT_TRASH_KEEP_PER_USER;
  return Number.isFinite(v) && v >= 1 ? Math.floor(v) : DEFAULT_TRASH_KEEP_PER_USER;
}

export function getCookieSecure(deps: AppDeps): boolean {
  return deps.cookieSecure ?? false;
}

export function authMiddleware(deps: AppDeps): MiddlewareHandler<ApiEnv> {
  return createMiddleware(async (c, next) => {
    const publicKey = `${c.req.method.toUpperCase()} ${c.req.path}`;
    if (PUBLIC_ROUTES.has(publicKey)) return next();

    const token = getCookie(c, SESSION_COOKIE);
    if (!token) return c.json({ error: '请先登录' }, 401);

    const session = getSession(deps.db, token);
    if (!session) return c.json({ error: '登录已失效，请重新登录' }, 401);

    const userRow = findUserById(deps.db, session.user_id);
    if (!userRow) return c.json({ error: '登录已失效，请重新登录' }, 401);

    touchSession(deps.db, session.token_hash, getSessionDays(deps));
    c.set('user', toUserDTO(userRow));
    c.set('sessionTokenHash', session.token_hash);
    await next();
  });
}
