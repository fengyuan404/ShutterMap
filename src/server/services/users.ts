/**
 * 用户服务（Phase 1）：用户行映射、创建/查询、管理员重置密码与旧数据认领。
 * 邮箱统一小写归一；用户名保留显示写法（唯一性由 COLLATE NOCASE 索引保证）。
 */
import type { Database } from 'better-sqlite3';
import { nanoid } from 'nanoid';
import type { UserDTO } from '../../shared/api';
import { hashPassword } from './password';
import { deleteSessionsForUser } from './session';

export interface UserRow {
  id: string;
  email: string;
  username: string;
  password_hash: string;
  email_verified_at: string | null;
  role: string;
  created_at: string;
  updated_at: string;
}

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();
export const normalizeUsername = (username: string): string => username.trim();

export function toUserDTO(row: UserRow): UserDTO {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    emailVerified: row.email_verified_at !== null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 标记邮箱已验证（首次验证时间保留，不覆盖已有值）；调用方负责提交事务 */
export function markEmailVerified(
  db: Database,
  userId: string,
  now: Date = new Date(),
): void {
  const ts = now.toISOString();
  db.prepare(
    'UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?',
  ).run(ts, ts, userId);
}

export function findUserByEmail(db: Database, email: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(normalizeEmail(email)) as
    | UserRow
    | undefined;
}

export function findUserByUsername(db: Database, username: string): UserRow | undefined {
  return db
    .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
    .get(normalizeUsername(username)) as UserRow | undefined;
}

export function findUserById(db: Database, id: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}

export interface CreateUserInput {
  email: string;
  username: string;
  password: string;
}

/** 创建用户；唯一约束冲突抛 SQLite 错误，由调用方映射 409 */
export async function createUser(db: Database, input: CreateUserInput): Promise<UserRow> {
  const email = normalizeEmail(input.email);
  const username = normalizeUsername(input.username);
  const passwordHash = await hashPassword(input.password);
  const now = new Date().toISOString();
  const id = nanoid(10);
  db.prepare(
    `INSERT INTO users (id, email, username, password_hash, email_verified_at, role, created_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, 'user', ?, ?)`,
  ).run(id, email, username, passwordHash, now, now);
  return findUserById(db, id) as UserRow;
}

/** 管理员 CLI：按邮箱重置密码并吊销该用户全部会话；找不到用户返回 false */
export async function resetUserPassword(
  db: Database,
  email: string,
  newPassword: string,
): Promise<boolean> {
  const user = findUserByEmail(db, email);
  if (!user) return false;
  const passwordHash = await hashPassword(newPassword);
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
    passwordHash,
    new Date().toISOString(),
    user.id,
  );
  deleteSessionsForUser(db, user.id);
  return true;
}

/** 迁移旧本地数据：把所有 owner_id IS NULL 的未认领机位归到指定邮箱账号；返回认领数量 */
export function claimLegacySpots(db: Database, email: string): { claimed: number; userId: string } {
  const user = findUserByEmail(db, email);
  if (!user) throw new Error(`找不到用户：${email}`);
  const info = db
    .prepare('UPDATE spots SET owner_id = ? WHERE owner_id IS NULL')
    .run(user.id);
  return { claimed: info.changes, userId: user.id };
}
