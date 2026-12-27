/**
 * 邮箱验证码（6 位数字，2026-12-28 起替代注册/邮箱验证的链接 token）：
 * - 按规范化邮箱存储，一条记录 = 当前有效验证码（重发作废旧码）；
 * - 只存加盐 SHA-256（盐随机 8 字节），不存明文；
 * - 有效期 10 分钟、一次性、最多尝试 5 次（第 5 次错误后作废）；
 * - 过期记录在签发与启动时清理。
 */
import crypto from 'node:crypto';
import type { Database } from 'better-sqlite3';

export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;

interface EmailCodeRow {
  email: string;
  code_hash: string;
  salt: string;
  attempts: number;
  expires_at: string;
  created_at: string;
}

const normalizeCodeEmail = (email: string): string => email.trim().toLowerCase();

const hashCode = (salt: string, code: string): string =>
  crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');

/** 清理过期验证码（启动时与签发时调用） */
export function deleteExpiredEmailCodes(db: Database, now: Date = new Date()): number {
  const info = db.prepare('DELETE FROM email_codes WHERE expires_at <= ?').run(now.toISOString());
  return info.changes;
}

/** 删除某邮箱的验证码（管理员标记已验证 / 清理时） */
export function deleteEmailCode(db: Database, email: string): void {
  db.prepare('DELETE FROM email_codes WHERE email = ?').run(normalizeCodeEmail(email));
}

/** 签发 6 位数字验证码（10 分钟有效，作废旧码）；返回明文供邮件发送，DB 只存加盐哈希 */
export function issueEmailCode(
  db: Database,
  email: string,
  now: Date = new Date(),
): { code: string; expiresAt: string } {
  const norm = normalizeCodeEmail(email);
  deleteEmailCode(db, norm);
  deleteExpiredEmailCodes(db, now);
  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  const salt = crypto.randomBytes(8).toString('hex');
  const expiresAt = new Date(now.getTime() + EMAIL_CODE_TTL_MS).toISOString();
  db.prepare(
    `INSERT INTO email_codes (email, code_hash, salt, attempts, expires_at, created_at)
     VALUES (?, ?, ?, 0, ?, ?)`,
  ).run(norm, hashCode(salt, code), salt, expiresAt, now.toISOString());
  return { code, expiresAt };
}

/**
 * 校验并消费验证码（成功删除记录；错误累加尝试次数，达到上限作废）。
 * 返回 true 表示验证码有效且已消费。
 */
export function consumeEmailCode(
  db: Database,
  email: string,
  code: string,
  now: Date = new Date(),
): boolean {
  const norm = normalizeCodeEmail(email);
  const row = db.prepare('SELECT * FROM email_codes WHERE email = ?').get(norm) as
    | EmailCodeRow
    | undefined;
  if (!row) return false;
  if (new Date(row.expires_at).getTime() <= now.getTime()) {
    deleteEmailCode(db, norm);
    return false;
  }
  if (row.attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
    deleteEmailCode(db, norm);
    return false;
  }
  const actual = hashCode(row.salt, code.trim());
  const ok =
    actual.length === row.code_hash.length &&
    crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(row.code_hash));
  if (!ok) {
    const nextAttempts = row.attempts + 1;
    if (nextAttempts >= EMAIL_CODE_MAX_ATTEMPTS) {
      deleteEmailCode(db, norm);
    } else {
      db.prepare('UPDATE email_codes SET attempts = ? WHERE email = ?').run(nextAttempts, norm);
    }
    return false;
  }
  deleteEmailCode(db, norm);
  return true;
}
