/**
 * 服务端契约测试辅助（Phase 1）：注册测试用户、提取会话 cookie、带认证请求。
 * 不参与 Vitest 收集（文件名非 *.test.ts）。
 */
import type { Hono } from 'hono';
import type { UserDTO } from '../shared/api';
import type { ApiEnv } from './services/auth';

export type ApiApp = Hono<ApiEnv>;

export const ORIGIN = 'http://localhost';

export const jsonInit = (body: unknown, method = 'POST'): RequestInit => ({
  method,
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json', origin: ORIGIN },
});

export function extractSessionCookie(res: Response): string {
  const headers = res.headers as Headers & { getSetCookie?: () => string[] };
  const list = headers.getSetCookie?.() ?? [res.headers.get('set-cookie') ?? ''];
  for (const raw of list) {
    const m = /(?:^|,\s*)sm_session=([^;]+)/.exec(raw);
    if (m) return `sm_session=${m[1]}`;
  }
  throw new Error('响应未包含 sm_session cookie');
}

export interface TestClient {
  user: UserDTO;
  cookie: string;
  /** 自动附加 cookie 与非 GET 的 Origin 的请求方法 */
  request: (path: string, init?: RequestInit) => Promise<Response>;
  json: (path: string, body: unknown, method?: string) => Promise<Response>;
}

export function clientFor(app: ApiApp, user: UserDTO, cookie: string): TestClient {
  const request = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    headers.set('cookie', cookie);
    const method = (init.method ?? 'GET').toUpperCase();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !headers.has('origin')) {
      headers.set('origin', ORIGIN);
    }
    return await app.request(path, { ...init, headers });
  };
  const json = (path: string, body: unknown, method = 'POST'): Promise<Response> =>
    request(path, {
      method,
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    });
  return { user, cookie, request, json };
}

export async function registerUser(
  app: ApiApp,
  over: Partial<{ email: string; username: string; password: string }> = {},
): Promise<TestClient> {
  const id = Math.random().toString(36).slice(2, 8);
  const email = over.email ?? `u${id}@example.com`;
  const username = over.username ?? `user${id}`;
  const password = over.password ?? 'password123';
  const res = await app.request('/api/auth/register', jsonInit({ email, username, password }));
  if (res.status !== 201) {
    throw new Error(`注册测试用户失败：${res.status} ${await res.text()}`);
  }
  const user = (await res.json()) as UserDTO;
  const cookie = extractSessionCookie(res);
  return clientFor(app, user, cookie);
}

export async function loginClient(
  app: ApiApp,
  email: string,
  password: string,
): Promise<TestClient> {
  const res = await app.request('/api/auth/login', jsonInit({ email, password }));
  if (res.status !== 200) {
    throw new Error(`登录测试用户失败：${res.status} ${await res.text()}`);
  }
  const user = (await res.json()) as UserDTO;
  const cookie = extractSessionCookie(res);
  return clientFor(app, user, cookie);
}
