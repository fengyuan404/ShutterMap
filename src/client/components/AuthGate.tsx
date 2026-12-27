import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import App from '../App';
import AuthScreen from './AuthScreen';
import {
  ConfirmEmailScreen,
  ResetPasswordScreen,
  ResendVerificationForm,
  VerifyEmailScreen,
} from './EmailActionScreens';
import { api, ApiRequestError, setUnauthorizedHandler } from '../lib/api';
import { useAppConfig } from '../hooks/useConfig';
import { AuthContext } from '../hooks/useAuth';
import type { PasswordChangeInput, UserDTO } from '../../shared/api';

/** Phase 1 禁用私有接口/图片 SW 缓存；这里清理旧版本遗留的 api / media 缓存，防跨账号泄漏 */
async function clearPrivateCaches(): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    await Promise.all(['api', 'media'].map((name) => caches.delete(name)));
  } catch {
    // 清理失败不影响登录/退出主流程
  }
}

type EmailActionKind = 'verify' | 'reset' | 'confirm';

interface EmailAction {
  kind: EmailActionKind;
  token: string;
}

/** 邮件深链（无路由）按 pathname + ?token= 分发；服务端 GET 不消费 token */
function parseEmailAction(): EmailAction | null {
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  const kinds: Record<string, EmailActionKind> = {
    '/verify-email': 'verify',
    '/reset-password': 'reset',
    '/confirm-email': 'confirm',
  };
  const kind = kinds[pathname];
  if (!kind) return null;
  const token = new URLSearchParams(window.location.search).get('token')?.trim() ?? '';
  return { kind, token };
}

function clearEmailActionUrl(): void {
  window.history.replaceState(null, '', '/');
}

/** 登录态守卫：检查 /api/auth/me → 未登录显示登录/注册页，已登录渲染主应用 */
export default function AuthGate() {
  const qc = useQueryClient();
  const { data: appConfig, isPending: configPending } = useAppConfig();
  /** undefined = 正在检查登录态；null = 未登录 */
  const [user, setUser] = useState<UserDTO | null | undefined>(undefined);
  const [bootError, setBootError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [emailAction, setEmailAction] = useState<EmailAction | null>(() => parseEmailAction());

  const resetLocal = useCallback(
    (message?: string) => {
      qc.clear();
      void clearPrivateCaches();
      setUser(null);
      setNotice(message ?? null);
    },
    [qc],
  );

  const loadMe = useCallback(async () => {
    setBootError(null);
    setUser(undefined);
    try {
      const me = await api.me();
      setUser(me);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        setUser(null);
      } else {
        setUser(null);
        setBootError(err instanceof Error ? err.message : '加载登录状态失败');
      }
    }
  }, []);

  useEffect(() => {
    void clearPrivateCaches(); // 旧版本（演示站）遗留缓存一次性清理
    void loadMe();
  }, [loadMe]);

  useEffect(() => {
    setUnauthorizedHandler(() => resetLocal());
    return () => setUnauthorizedHandler(null);
  }, [resetLocal]);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // 会话已被吊销/网络异常也本地退出
    }
    resetLocal();
  }, [resetLocal]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const input: PasswordChangeInput = { currentPassword, newPassword };
      await api.changePassword(input);
      // 服务端已吊销全部会话（含当前），本地同步回到登录页
      resetLocal('密码已修改，请使用新密码重新登录');
    },
    [resetLocal],
  );

  const finishEmailAction = useCallback(
    (actionNotice?: string) => {
      clearEmailActionUrl();
      setEmailAction(null);
      resetLocal(actionNotice);
    },
    [resetLocal],
  );

  const backFromEmailAction = useCallback(() => {
    clearEmailActionUrl();
    setEmailAction(null);
  }, []);

  // 邮件深链优先于登录态判定：验证/重置/改邮箱确认页无需登录即可操作
  if (emailAction) {
    const props = {
      token: emailAction.token,
      onDone: finishEmailAction,
      onBack: backFromEmailAction,
    };
    if (emailAction.kind === 'verify') return <VerifyEmailScreen {...props} />;
    if (emailAction.kind === 'reset') return <ResetPasswordScreen {...props} />;
    return <ConfirmEmailScreen {...props} />;
  }

  if (user === undefined && !bootError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-ink text-sm text-fog">
        正在验证登录状态…
      </div>
    );
  }

  if (bootError && user === null) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-ink p-4">
        <div className="viewfinder w-full max-w-sm rounded-xl border border-line bg-panel p-5 text-center">
          <span className="vf-b" />
          <p className="text-sm text-chalk">无法连接到 ShutterMap</p>
          <p className="mt-1 text-xs text-fog">{bootError}</p>
          <button
            type="button"
            onClick={() => void loadMe()}
            className="mt-4 rounded-md bg-gold px-4 py-2 text-xs font-medium text-ink"
          >
            重试
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        notice={notice}
        onAuthed={(authed) => {
          qc.clear();
          void clearPrivateCaches();
          setNotice(null);
          setUser(authed);
        }}
      />
    );
  }

  // 强制邮箱验证：仅在开关开启时拦截未验证会话（本地开发默认关闭，/api/config 下发）
  if (!user.emailVerified && appConfig?.emailVerificationRequired !== false) {
    if (configPending) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-ink text-sm text-fog">
          正在加载配置…
        </div>
      );
    }
    return (
      <div className="flex h-full w-full items-center justify-center overflow-y-auto bg-ink p-4">
        <div className="viewfinder w-full max-w-sm rounded-xl border border-line bg-panel p-6 shadow-2xl shadow-black/50">
          <span className="vf-b" />
          <p className="font-mono text-[10px] tracking-[0.25em] text-gold">
            SHUTTERMAP · VERIFY EMAIL
          </p>
          <h1 className="mt-1 text-xl font-medium text-chalk">请先验证邮箱</h1>
          <p className="mt-1 text-xs leading-5 text-fog">
            当前账号 {user.email} 尚未完成邮箱验证；验证后才能使用机位库等功能。
          </p>
          <ResendVerificationForm initialEmail={user.email} />
          <button
            type="button"
            onClick={() => void logout()}
            className="mt-3 w-full rounded-md border border-line px-3 py-2 text-xs text-fog transition-colors hover:border-red-400/50 hover:text-red-300"
          >
            退出登录
          </button>
        </div>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user, logout, changePassword }}>
      <App />
    </AuthContext.Provider>
  );
}
