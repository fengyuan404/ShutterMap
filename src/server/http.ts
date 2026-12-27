import type { Context } from 'hono';
import type { ZodError } from 'zod';

/** zod 校验失败 → 400 { error: 首条错误信息 }（§6.3） */
export function badRequest(c: Context, error: ZodError): Response {
  const first = error.issues[0];
  const where = first?.path?.length ? `${first.path.join('.')}: ` : '';
  return c.json({ error: `入参校验失败——${where}${first?.message ?? '未知错误'}` }, 400);
}
