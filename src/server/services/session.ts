/**
 * 会话服务（Phase 1，ADR 0001）：不透明随机 token 放 cookie，数据库只存 SHA-256。
 * 默认有效期由 AppDeps.sessionDays 控制（30 天），每次认证滚动续期。
 */
import type { Database } from 'better-sqlite3';
import { createHash, randomBytes } from 'node:crypto';

export const SESSION_COOKIE = 'sm_session';
export const DEFAULT_SESSION_DAYS = 30;
export const DEFAULT_TRASH_KEEP_PER_USER = 20;

export interface SessionRow {
  token_hash: string;
  user_id: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
}

export const generateSessionToken = (): string => randomBytes(32).toString('base64url');

export const hashSessionToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

export function createSession(
  db: Database,
  userId: string,
  ttlDays: number,
  now: Date = new Date(),
): { token: string; expiresAt: string } {
  const token = generateSessionToken();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(hashSessionToken(token), userId, nowIso, nowIso, expiresAt);
  return { token, expiresAt };
}

/** 取有效会话；过期会话顺手删除并返回 null */
export function getSession(
  db: Database,
  token: string,
  now: Date = new Date(),
): SessionRow | null {
  const tokenHash = hashSessionToken(token);
  const row = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(tokenHash) as
    | SessionRow
    | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= now.getTime()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return row;
}

/** 滚动续期：更新最后活跃时间与过期时间（单进程低并发下每次认证写入可接受） */
export function touchSession(
  db: Database,
  tokenHash: string,
  ttlDays: number,
  now: Date = new Date(),
): void {
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    'UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?',
  ).run(nowIso, expiresAt, tokenHash);
}

export function deleteSession(db: Database, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(token));
}

export function deleteSessionsForUser(db: Database, userId: string): number {
  return db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId).changes;
}

export function deleteExpiredSessions(db: Database, now: Date = new Date()): number {
  return db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString()).changes;
}
