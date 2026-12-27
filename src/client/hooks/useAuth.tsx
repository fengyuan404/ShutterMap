import { createContext, useContext } from 'react';
import type { UserDTO } from '../../shared/api';

export interface AuthContextValue {
  user: UserDTO;
  logout: () => Promise<void>;
  /** 修改密码；成功后服务端吊销全部会话，客户端回到登录页并提示 */
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth 必须在 AuthGate 内使用');
  return ctx;
}
