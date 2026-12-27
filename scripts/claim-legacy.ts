#!/usr/bin/env node
/**
 * 管理员 CLI：把老版本未认领的机位（owner_id IS NULL）归到指定邮箱账号（Phase 1，ADR 0001/0004）。
 * 用法：pnpm legacy:claim <邮箱>
 */
import { openDatabase, resolvePaths } from '../src/server/db';
import { claimLegacySpots } from '../src/server/services/users';

function main(): void {
  const email = process.argv[2]?.trim();
  if (!email) {
    console.error('用法：pnpm legacy:claim <邮箱>');
    process.exit(2);
  }
  const paths = resolvePaths();
  const db = openDatabase();
  try {
    const { claimed, userId } = claimLegacySpots(db, email);
    console.log(`已把 ${claimed} 个未认领机位归属到 ${email}（用户 ${userId}，数据目录：${paths.dataDir}）`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

main();
