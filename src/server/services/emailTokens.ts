/**
 * 邮箱一次性令牌（Phase 3B）：邮箱验证 / 自助找回密码 / 修改邮箱确认。
 *
 * 约定（与 session 一致）：
 * - 原文 = 32 字节随机数 base64url，只出现在邮件链接里；
 * - 数据库只存 SHA-256；一次性使用（used_at），带过期时间；
 * - 同一用户同一用途签发新令牌时作废旧令牌；过期/已用令牌在签发与启动时清理。
 */
import crypto from 'node:crypto';
import type { Database } from 'better-sqlite3';

export const EMAIL_TOKEN_PURPOSES = ['verify_email', 'reset_password', 'change_email'] as const;
export type EmailTokenPurpose = (typeof EMAIL_TOKEN_PURPOSES)[number];

export const VERIFY_EMAIL_TTL_MS = 24 * 60 * 60 * 1000;
export const RESET_PASSWORD_TTL_MS = 30 * 60 * 1000;
export const CHANGE_EMAIL_TTL_MS = 24 * 60 * 60 * 1000;

export interface EmailTokenRow {
  token_hash: string;
  user_id: string;
  purpose: EmailTokenPurpose;
  payload: string | null;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export function generateEmailToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashEmailToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** 清理已过期或已使用的令牌（启动时与签发时调用，无需定时任务） */
export function deleteExpiredEmailTokens(db: Database, now: Date = new Date()): number {
  const info = db
    .prepare('DELETE FROM email_tokens WHERE expires_at <= ? OR used_at IS NOT NULL')
    .run(now.toISOString());
  return info.changes;
}

/** 删除某用户全部邮件令牌（重置密码 / 改邮箱成功后 / CLI 标记已验证时） */
export function deleteEmailTokensForUser(db: Database, userId: string): void {
  db.prepare('DELETE FROM email_tokens WHERE user_id = ?').run(userId);
}

/** 删除某用户某用途的全部令牌（签发新令牌前作废旧令牌） */
export function deleteEmailTokensForUserPurpose(
  db: Database,
  userId: string,
  purpose: EmailTokenPurpose,
): void {
  db.prepare('DELETE FROM email_tokens WHERE user_id = ? AND purpose = ?').run(userId, purpose);
}

export interface IssueEmailTokenInput {
  userId: string;
  purpose: EmailTokenPurpose;
  payload?: string | null;
  ttlMs: number;
  now?: Date;
}

export function issueEmailToken(
  db: Database,
  input: IssueEmailTokenInput,
): { token: string; expiresAt: string } {
  const now = input.now ?? new Date();
  deleteEmailTokensForUserPurpose(db, input.userId, input.purpose);
  deleteExpiredEmailTokens(db, now);
  const token = generateEmailToken();
  const tokenHash = hashEmailToken(token);
  const expiresAt = new Date(now.getTime() + input.ttlMs).toISOString();
  db.prepare(
    `INSERT INTO email_tokens (token_hash, user_id, purpose, payload, expires_at, used_at, created_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?)`,
  ).run(tokenHash, input.userId, input.purpose, input.payload ?? null, expiresAt, now.toISOString());
  return { token, expiresAt };
}

/** 查询仍有效（未使用且未过期）的令牌行；无效返回 undefined（不消费） */
export function findValidEmailToken(
  db: Database,
  token: string,
  purpose: EmailTokenPurpose,
  now: Date = new Date(),
): EmailTokenRow | undefined {
  const row = db
    .prepare('SELECT * FROM email_tokens WHERE token_hash = ? AND purpose = ?')
    .get(hashEmailToken(token), purpose) as EmailTokenRow | undefined;
  if (!row || row.used_at) return undefined;
  if (new Date(row.expires_at).getTime() <= now.getTime()) return undefined;
  return row;
}

/**
 * 消费令牌：校验有效后在调用方事务内标记 used_at。
 * 返回令牌行；无效/已用/过期/并发消费失败返回 undefined。
 */
export function consumeEmailToken(
  db: Database,
  token: string,
  purpose: EmailTokenPurpose,
  now: Date = new Date(),
): EmailTokenRow | undefined {
  const row = findValidEmailToken(db, token, purpose, now);
  if (!row) return undefined;
  const info = db
    .prepare('UPDATE email_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL')
    .run(now.toISOString(), row.token_hash);
  if (info.changes !== 1) return undefined;
  return { ...row, used_at: now.toISOString() };
}

/** 按令牌原文删除令牌（发送失败回滚刚签发的令牌） */
export function revokeEmailToken(db: Database, token: string): void {
  db.prepare('DELETE FROM email_tokens WHERE token_hash = ?').run(hashEmailToken(token));
}
