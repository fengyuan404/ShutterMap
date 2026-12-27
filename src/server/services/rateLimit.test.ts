import { describe, expect, it } from 'vitest';
import { createRateLimiter } from './rateLimit';
import { createSession, deleteSession, getSession, hashSessionToken } from './session';
import { openDatabase } from '../db';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('限流器（Phase 1）', () => {
  it('固定窗口内超过阈值拒绝并给出 Retry-After 秒数；窗口过后恢复', () => {
    let now = 1000;
    const limiter = createRateLimiter(() => now);
    const rule = { limit: 2, windowMs: 10_000 };
    expect(limiter.check('k', rule)).toEqual({ allowed: true });
    expect(limiter.check('k', rule)).toEqual({ allowed: true });
    const denied = limiter.check('k', rule);
    expect(denied.allowed).toBe(false);
    if (!denied.allowed) expect(denied.retryAfterSeconds).toBe(10);
    now += 10_000;
    expect(limiter.check('k', rule)).toEqual({ allowed: true });
    // 不同 key 互不影响
    expect(limiter.check('other', rule)).toEqual({ allowed: true });
  });
});

describe('会话服务（Phase 1）', () => {
  it('创建/读取/哈希存储/过期删除/按 token 删除', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'shuttermap-session-'));
    const db = openDatabase(dir);
    try {
      const now = new Date('2026-12-27T00:00:00.000Z');
      // 直接造用户行（会话表有外键）
      db.prepare(
        `INSERT INTO users (id, email, username, password_hash, email_verified_at, role, created_at, updated_at)
         VALUES ('u1', 'u1@example.com', 'u1', 'x', NULL, 'user', ?, ?)`,
      ).run(now.toISOString(), now.toISOString());

      const { token, expiresAt } = createSession(db, 'u1', 30, now);
      expect(expiresAt).toBe('2027-01-26T00:00:00.000Z');
      // 数据库存的是哈希而非明文 token
      const row = db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string };
      expect(row.token_hash).toBe(hashSessionToken(token));
      expect(row.token_hash).not.toBe(token);

      const found = getSession(db, token, new Date('2026-12-28T00:00:00.000Z'));
      expect(found?.user_id).toBe('u1');
      // 过期后读取返回 null 并删除
      expect(getSession(db, token, new Date('2027-02-01T00:00:00.000Z'))).toBeNull();
      expect((db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n).toBe(0);

      const second = createSession(db, 'u1', 30, now);
      deleteSession(db, second.token);
      expect(getSession(db, second.token, now)).toBeNull();
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});
