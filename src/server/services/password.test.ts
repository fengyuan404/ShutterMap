import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password';

describe('密码哈希（scrypt，Phase 1）', () => {
  it('哈希格式带参数前缀、盐随机；验证正确/错误密码', async () => {
    const a = await hashPassword('correct horse battery staple');
    const b = await hashPassword('correct horse battery staple');
    expect(a).toMatch(/^scrypt\$16384\$8\$1\$[\w-]+\$[\w-]+$/);
    expect(a).not.toBe(b); // 随机盐
    expect(await verifyPassword('correct horse battery staple', a)).toBe(true);
    expect(await verifyPassword('wrong password', a)).toBe(false);
    expect(await verifyPassword('correct horse battery staple', b)).toBe(true);
  });

  it('损坏/非法哈希优雅返回 false，不抛异常', async () => {
    for (const bad of [
      '',
      'plain-text',
      'scrypt$bad$8$1$abc$def',
      'scrypt$16384$8$1$!!!$!!!',
      'bcrypt$10$abc$def$ghi$jkl',
    ]) {
      expect(await verifyPassword('password123', bad)).toBe(false);
    }
  });
});
