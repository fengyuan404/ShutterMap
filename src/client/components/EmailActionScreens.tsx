import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../lib/api';

const inputClass =
  'w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none';

function ActionCard({
  tag,
  title,
  subtitle,
  children,
}: {
  tag: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full w-full items-center justify-center overflow-y-auto bg-ink p-4">
      <div className="viewfinder w-full max-w-sm rounded-xl border border-line bg-panel p-6 shadow-2xl shadow-black/50">
        <span className="vf-b" />
        <p className="font-mono text-[10px] tracking-[0.25em] text-gold">SHUTTERMAP · {tag}</p>
        <h1 className="mt-1 text-xl font-medium text-chalk">{title}</h1>
        {subtitle && <p className="mt-1 text-xs leading-5 text-fog">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}

function SuccessBox({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs leading-5 text-gold">
      {children}
    </p>
  );
}

function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 rounded-md border border-red-400/40 bg-red-400/10 px-3 py-2 text-xs leading-5 text-red-300">
      {children}
    </p>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="mt-3 w-full rounded-md border border-line px-3 py-2 text-xs text-fog transition-colors hover:border-gold/50 hover:text-gold"
    >
      返回登录
    </button>
  );
}

/** 重新发送验证邮件的小表单（验证失败页/AuthScreen 复用） */
export function ResendVerificationForm({ initialEmail = '' }: { initialEmail?: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialEmail) setEmail(initialEmail);
    setSent(false);
  }, [initialEmail]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await api.resendVerification({ email });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="mt-4 flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-xs text-fog">
        重新发送验证邮件
        <input
          type="email"
          required
          maxLength={254}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setSent(false);
          }}
          placeholder="注册时使用的邮箱"
          className={inputClass}
        />
      </label>
      {sent && (
        <p className="rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs leading-5 text-gold">
          如果该邮箱存在且尚未验证，验证邮件已重新发送，请查收（包括垃圾邮件）。
        </p>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
      <button
        type="submit"
        disabled={busy}
        className="rounded-md border border-gold/50 px-3 py-2 text-xs text-gold transition-colors hover:bg-gold/10 disabled:opacity-50"
      >
        {busy ? '发送中…' : '发送验证邮件'}
      </button>
    </form>
  );
}

interface ActionScreenProps {
  token: string;
  onDone: (notice?: string) => void;
  onBack: () => void;
}

/** /verify-email?token=… —— 加载即 POST 验证（GET 链接本身不消费 token） */
export function VerifyEmailScreen({ token, onDone, onBack }: ActionScreenProps) {
  const [phase, setPhase] = useState<'working' | 'success' | 'error'>(
    token ? 'working' : 'error',
  );
  const [error, setError] = useState<string | null>(
    token ? null : '缺少验证令牌，请重新打开邮件中的验证链接',
  );
  const startedRef = useRef(false);

  const run = async () => {
    if (!token) return;
    setPhase('working');
    setError(null);
    try {
      await api.verifyEmail({ token });
      setPhase('success');
    } catch (err) {
      setPhase('error');
      setError(err instanceof Error ? err.message : '邮箱验证失败');
    }
  };

  useEffect(() => {
    // React StrictMode 开发态会重复执行 effect：用 ref 防重复消费一次性 token
    if (!token || startedRef.current) return;
    startedRef.current = true;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return (
    <ActionCard tag="VERIFY EMAIL" title="验证邮箱">
      {phase === 'working' && (
        <p className="mt-4 text-xs text-fog">正在验证你的邮箱，请稍候…</p>
      )}
      {phase === 'success' && (
        <>
          <SuccessBox>邮箱验证成功，现在可以使用邮箱和密码登录了。</SuccessBox>
          <button
            type="button"
            onClick={() => onDone('邮箱验证成功，请使用邮箱和密码登录')}
            className="mt-4 w-full rounded-md bg-gold px-4 py-2.5 text-sm font-medium text-ink transition-opacity hover:opacity-90"
          >
            前往登录
          </button>
        </>
      )}
      {phase === 'error' && (
        <>
          <ErrorBox>{error ?? '验证链接无效或已过期'}</ErrorBox>
          {token && (
            <button
              type="button"
              onClick={() => void run()}
              className="mt-3 w-full rounded-md border border-line px-3 py-2 text-xs text-chalk transition-colors hover:border-gold/50 hover:text-gold"
            >
              重试验证
            </button>
          )}
          <ResendVerificationForm />
          <BackButton onBack={onBack} />
        </>
      )}
    </ActionCard>
  );
}

/** /reset-password?token=… —— 设置新密码；成功后服务端吊销全部会话并回登录页 */
export function ResetPasswordScreen({ token, onDone, onBack }: ActionScreenProps) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (password.length < 8) {
      setError('新密码至少 8 位');
      return;
    }
    if (password !== confirm) {
      setError('两次输入的新密码不一致');
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword({ token, newPassword: password });
      onDone('密码已重置，请使用新密码登录');
    } catch (err) {
      setError(err instanceof Error ? err.message : '重置密码失败');
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <ActionCard tag="RESET PASSWORD" title="重置密码">
        <ErrorBox>重置链接无效或已过期，请重新申请找回密码。</ErrorBox>
        <BackButton onBack={onBack} />
      </ActionCard>
    );
  }

  return (
    <ActionCard tag="RESET PASSWORD" title="重置密码" subtitle="设置新密码后，所有设备需要重新登录。">
      <form onSubmit={(e) => void submit(e)} className="mt-4 flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-xs text-fog">
          新密码
          <input
            type="password"
            required
            minLength={8}
            maxLength={200}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="至少 8 位"
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-fog">
          再次输入新密码
          <input
            type="password"
            required
            minLength={8}
            maxLength={200}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="再次输入新密码"
            className={inputClass}
          />
        </label>
        {error && <ErrorBox>{error}</ErrorBox>}
        <button
          type="submit"
          disabled={busy}
          className="mt-1 rounded-md bg-gold px-4 py-2.5 text-sm font-medium text-ink transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {busy ? '提交中…' : '设置新密码'}
        </button>
      </form>
      <BackButton onBack={onBack} />
    </ActionCard>
  );
}

/** /confirm-email?token=… —— 加载即确认修改邮箱；成功后全部会话被吊销，需用新邮箱登录 */
export function ConfirmEmailScreen({ token, onDone, onBack }: ActionScreenProps) {
  const [phase, setPhase] = useState<'working' | 'success' | 'error'>(
    token ? 'working' : 'error',
  );
  const [error, setError] = useState<string | null>(
    token ? null : '缺少确认令牌，请重新打开邮件中的确认链接',
  );
  const startedRef = useRef(false);

  const run = async () => {
    if (!token) return;
    setPhase('working');
    setError(null);
    try {
      await api.confirmEmailChange({ token });
      setPhase('success');
    } catch (err) {
      setPhase('error');
      setError(err instanceof Error ? err.message : '确认修改邮箱失败');
    }
  };

  useEffect(() => {
    // React StrictMode 开发态防重复消费一次性 token
    if (!token || startedRef.current) return;
    startedRef.current = true;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return (
    <ActionCard tag="CONFIRM EMAIL" title="确认修改邮箱">
      {phase === 'working' && <p className="mt-4 text-xs text-fog">正在确认新邮箱，请稍候…</p>}
      {phase === 'success' && (
        <>
          <SuccessBox>邮箱已修改。所有设备已退出登录，请使用新邮箱重新登录。</SuccessBox>
          <button
            type="button"
            onClick={() => onDone('邮箱已修改，请使用新邮箱重新登录')}
            className="mt-4 w-full rounded-md bg-gold px-4 py-2.5 text-sm font-medium text-ink transition-opacity hover:opacity-90"
          >
            前往登录
          </button>
        </>
      )}
      {phase === 'error' && (
        <>
          <ErrorBox>{error ?? '确认链接无效或已过期'}</ErrorBox>
          {token && (
            <button
              type="button"
              onClick={() => void run()}
              className="mt-3 w-full rounded-md border border-line px-3 py-2 text-xs text-chalk transition-colors hover:border-gold/50 hover:text-gold"
            >
              重试确认
            </button>
          )}
          <BackButton onBack={onBack} />
        </>
      )}
    </ActionCard>
  );
}
