/**
 * 认证中间件与安全设置读取（Phase 1，ADR 0001/0004；Phase 3B 增邮箱验证门禁）。
 * 公开端点仅 config / health / 认证公开接口（注册/登录/登出/邮箱验证与重发/找回密码/改邮箱确认）；
 * 其余 /api/* 必须携带有效会话 cookie。未验证邮箱的存量会话仅可访问 me/登出，其余返回 403。
 */
import { createMiddleware } from 'hono/factory';
import type { MiddlewareHandler } from 'hono';
import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { EMAIL_NOT_VERIFIED_CODE, type UserDTO } from '../../shared/api';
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
  'POST /api/auth/logout',
  'POST /api/auth/verify-email',
  'POST /api/auth/verify-email/resend',
  'POST /api/auth/forgot-password',
  'POST /api/auth/reset-password',
  'POST /api/auth/email-change/confirm',
]);

/** 未验证邮箱的存量会话仍可访问的路由（查看自身状态 / 退出登录） */
export const UNVERIFIED_ALLOWED_ROUTES = new Set(['GET /api/auth/me', 'POST /api/auth/logout']);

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

export function getEmailVerificationRequired(deps: AppDeps): boolean {
  return deps.emailVerificationRequired ?? true;
}

/**
 * 解析邮箱验证开关（index.ts 启动时用）：
 * - 显式设置 SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED=true/false 时以它为准；
 * - 未设置时默认 = NODE_ENV === 'production'（本地 pnpm dev/start 为非生产 → 默认关闭；
 *   Docker 镜像设置 NODE_ENV=production → 生产默认开启）。
 */
export function resolveEmailVerificationRequired(
  env: Record<string, string | undefined>,
): boolean {
  const raw = env.SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED?.trim().toLowerCase();
  if (raw && raw.length > 0) return ['1', 'true', 'yes'].includes(raw);
  return env.NODE_ENV === 'production';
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

    // Phase 3B：强制邮箱验证——存量未验证账号的会话仅放行 me/登出，其余接口 403
    // （本地开关关闭时跳过此门禁，免邮箱验证直接使用）
    if (
      getEmailVerificationRequired(deps) &&
      userRow.email_verified_at === null &&
      !UNVERIFIED_ALLOWED_ROUTES.has(publicKey)
    ) {
      return c.json({ error: '请先完成邮箱验证', code: EMAIL_NOT_VERIFIED_CODE }, 403);
    }

    const dto = toUserDTO(userRow);
    // 本地免验证开关关闭时对外统一视为已验证（兼容旧版本/缓存的 PWA 前端；真实 DB 状态不变）
    if (!getEmailVerificationRequired(deps)) dto.emailVerified = true;
    c.set('user', dto);
    c.set('sessionTokenHash', session.token_hash);
    await next();
  });
}
