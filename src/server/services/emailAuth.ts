/**
 * 邮箱认证流程（Phase 3B）：邮箱验证、自助重置密码、修改邮箱的一次性令牌消费与用户状态变更。
 * 路由层负责参数校验、限流、发信；本服务负责令牌 + 用户数据的原子变更。
 */
import type { Database } from 'better-sqlite3';
import { nanoid } from 'nanoid';
import type { UserRow } from './users';
import {
  findUserByEmail,
  findUserById,
  markEmailVerified,
  normalizeEmail,
  normalizeUsername,
} from './users';
import { hashPassword } from './password';
import { deleteSessionsForUser } from './session';
import { consumeEmailCode, deleteEmailCode } from './emailCodes';
import {
  CHANGE_EMAIL_TTL_MS,
  RESET_PASSWORD_TTL_MS,
  consumeEmailToken,
  deleteEmailTokensForUser,
  deleteEmailTokensForUserPurpose,
  findValidEmailToken,
  issueEmailToken,
} from './emailTokens';

export type RegisterWithCodeResult =
  | { ok: true; user: UserRow }
  | { ok: false; reason: 'invalid_code' };

/**
 * 邮箱验证码注册（强制验证模式）：在同一事务里消费验证码并创建已验证用户。
 * 验证码无效/过期/尝试次数用尽返回 invalid_code（不创建用户）；
 * 邮箱/用户名唯一冲突抛 SQLite 错误，由路由映射 409。
 */
export async function registerWithEmailCode(
  db: Database,
  input: { email: string; username: string; password: string; code: string },
  now: Date = new Date(),
): Promise<RegisterWithCodeResult> {
  const email = normalizeEmail(input.email);
  const username = normalizeUsername(input.username);
  const passwordHash = await hashPassword(input.password);
  const id = nanoid(10);
  const ts = now.toISOString();
  let created = false;
  const tx = db.transaction(() => {
    if (!consumeEmailCode(db, email, input.code, now)) return;
    db.prepare(
      `INSERT INTO users (id, email, username, password_hash, email_verified_at, role, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'user', ?, ?)`,
    ).run(id, email, username, passwordHash, ts, ts, ts);
    created = true;
  });
  tx();
  if (!created) return { ok: false, reason: 'invalid_code' };
  return { ok: true, user: findUserById(db, id) as UserRow };
}

/**
 * 用验证码验证已有未验证账号（用于历史未验证账号/登录回退）：
 * 校验并消费验证码、写入 email_verified_at；失败返回 null。
 */
export function verifyUserEmailWithCode(
  db: Database,
  email: string,
  code: string,
  now: Date = new Date(),
): UserRow | null {
  const norm = normalizeEmail(email);
  const user = findUserByEmail(db, norm);
  if (!user || user.email_verified_at !== null) return null;
  let ok = false;
  const tx = db.transaction(() => {
    if (!consumeEmailCode(db, norm, code, now)) return;
    markEmailVerified(db, user.id, now);
    ok = true;
  });
  tx();
  if (!ok) return null;
  return findUserById(db, user.id) ?? user;
}

/** 签发密码重置令牌（30min，作废旧重置令牌） */
export function issuePasswordResetToken(
  db: Database,
  userId: string,
  now: Date = new Date(),
): { token: string; expiresAt: string } {
  return issueEmailToken(db, {
    userId,
    purpose: 'reset_password',
    ttlMs: RESET_PASSWORD_TTL_MS,
    now,
  });
}

/** 签发修改邮箱确认令牌（24h，payload 存新邮箱，作废旧改邮箱令牌） */
export function issueEmailChangeToken(
  db: Database,
  userId: string,
  newEmail: string,
  now: Date = new Date(),
): { token: string; expiresAt: string } {
  return issueEmailToken(db, {
    userId,
    purpose: 'change_email',
    payload: normalizeEmail(newEmail),
    ttlMs: CHANGE_EMAIL_TTL_MS,
    now,
  });
}

export type ResetPasswordResult =
  | { ok: true; userId: string }
  | { ok: false; reason: 'invalid_token' };

/** 消费重置密码令牌：更新密码、若未验证则同时标记已验证、清空该用户全部邮件令牌并吊销全部会话 */
export async function resetPasswordByToken(
  db: Database,
  token: string,
  newPassword: string,
  now: Date = new Date(),
): Promise<ResetPasswordResult> {
  // 先不消费地校验一次，避免无效 token 触发无意义的 scrypt 计算
  const valid = findValidEmailToken(db, token, 'reset_password', now);
  if (!valid) return { ok: false, reason: 'invalid_token' };
  const passwordHash = await hashPassword(newPassword);

  let userId: string | null = null;
  const tx = db.transaction(() => {
    const row = consumeEmailToken(db, token, 'reset_password', now);
    if (!row) return;
    const ts = now.toISOString();
    db.prepare(
      `UPDATE users
       SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, ?), updated_at = ?
       WHERE id = ?`,
    ).run(passwordHash, ts, ts, row.user_id);
    deleteEmailTokensForUser(db, row.user_id);
    deleteSessionsForUser(db, row.user_id);
    userId = row.user_id;
  });
  tx();
  if (!userId) return { ok: false, reason: 'invalid_token' };
  return { ok: true, userId };
}

export type ConfirmEmailChangeResult =
  | { ok: true; userId: string; newEmail: string }
  | { ok: false; reason: 'invalid_token' | 'conflict' };

/**
 * 消费修改邮箱确认令牌：
 * - 校验令牌有效性与新邮箱唯一性（期间可能被他人占用 → conflict，不消费令牌）；
 * - 成功：更新 users.email + email_verified_at、清空全部邮件令牌、吊销全部会话（需用新邮箱重新登录）。
 */
export function confirmEmailChangeByToken(
  db: Database,
  token: string,
  now: Date = new Date(),
): ConfirmEmailChangeResult {
  let result: ConfirmEmailChangeResult = { ok: false, reason: 'invalid_token' };
  const tx = db.transaction(() => {
    const row = findValidEmailToken(db, token, 'change_email', now);
    if (!row || !row.payload) return;
    const user = findUserById(db, row.user_id);
    if (!user) return;
    const newEmail = normalizeEmail(row.payload);
    const existing = findUserByEmail(db, newEmail);
    if (existing && existing.id !== user.id) {
      result = { ok: false, reason: 'conflict' };
      return;
    }
    const consumed = consumeEmailToken(db, token, 'change_email', now);
    if (!consumed) return;
    const ts = now.toISOString();
    db.prepare(
      'UPDATE users SET email = ?, email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?',
    ).run(newEmail, ts, ts, user.id);
    deleteEmailTokensForUser(db, user.id);
    deleteSessionsForUser(db, user.id);
    result = { ok: true, userId: user.id, newEmail };
  });
  tx();
  return result;
}

/** 管理员 CLI：按邮箱标记已验证并清掉验证令牌；找不到用户返回 null */
export function verifyUserEmailByAdmin(
  db: Database,
  email: string,
  now: Date = new Date(),
): { user: UserRow; alreadyVerified: boolean } | null {
  const user = findUserByEmail(db, email);
  if (!user) return null;
  const alreadyVerified = user.email_verified_at !== null;
  const tx = db.transaction(() => {
    markEmailVerified(db, user.id, now);
    deleteEmailTokensForUserPurpose(db, user.id, 'verify_email');
    deleteEmailCode(db, user.email);
  });
  tx();
  return { user: findUserById(db, user.id) ?? user, alreadyVerified };
}
