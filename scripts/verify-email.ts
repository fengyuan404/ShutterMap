#!/usr/bin/env node
/**
 * 管理员 CLI：标记指定邮箱账号为已验证（Phase 3B 强制邮箱验证的兜底，类似 reset-password）。
 * 用法：pnpm user:verify-email <邮箱>
 */
import { openDatabase, resolvePaths } from '../src/server/db';
import { verifyUserEmailByAdmin } from '../src/server/services/emailAuth';

function main(): void {
  const email = process.argv[2]?.trim();
  if (!email) {
    console.error('用法：pnpm user:verify-email <邮箱>');
    process.exit(2);
  }

  const paths = resolvePaths();
  const db = openDatabase();
  try {
    const result = verifyUserEmailByAdmin(db, email);
    if (!result) {
      console.error(`找不到用户：${email}`);
      process.exitCode = 1;
      return;
    }
    if (result.alreadyVerified) {
      console.log(`${result.user.email} 的邮箱此前已验证（已清理待用验证令牌）`);
    } else {
      console.log(
        `已将 ${result.user.email} 标记为已验证并清理待用验证令牌（数据目录：${paths.dataDir}）`,
      );
    }
  } finally {
    db.close();
  }
}

main();
