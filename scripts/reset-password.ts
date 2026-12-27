#!/usr/bin/env node
/**
 * 管理员 CLI：重置指定邮箱用户密码并吊销其全部会话（Phase 1，ADR 0001）。
 * 用法：pnpm user:reset-password <邮箱>
 * 密码从标准输入读取（终端下隐藏输入；管道/重定向时读整行）。
 */
import { openDatabase, resolvePaths } from '../src/server/db';
import { resetUserPassword } from '../src/server/services/users';

async function readPassword(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    let data = '';
    for await (const chunk of process.stdin) data += chunk.toString('utf8');
    return data.replace(/\r?\n$/, '').trim();
  }
  process.stdout.write(prompt);
  return new Promise((resolve) => {
    let input = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    const cleanup = () => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.off('data', onData);
    };
    const onData = (ch: string) => {
      if (ch === '\u0003') {
        cleanup();
        process.stdout.write('\n');
        process.exit(130);
      }
      if (ch === '\r' || ch === '\n') {
        cleanup();
        process.stdout.write('\n');
        resolve(input);
        return;
      }
      if (ch === '\u007f' || ch === '\b') {
        input = input.slice(0, -1);
        return;
      }
      input += ch;
    };
    process.stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  const email = process.argv[2]?.trim();
  if (!email) {
    console.error('用法：pnpm user:reset-password <邮箱>');
    process.exit(2);
  }
  const password = (await readPassword('新密码（至少 8 位，输入不回显）：')).trim();
  if (password.length < 8) {
    console.error('新密码至少 8 位');
    process.exit(2);
  }

  const paths = resolvePaths();
  const db = openDatabase();
  try {
    const ok = await resetUserPassword(db, email, password);
    if (!ok) {
      console.error(`找不到用户：${email}`);
      process.exitCode = 1;
      return;
    }
    console.log(`已重置 ${email} 的密码并吊销该用户全部会话（数据目录：${paths.dataDir}）`);
  } finally {
    db.close();
  }
}

void main();
