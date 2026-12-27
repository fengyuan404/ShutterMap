import { useState, type FormEvent } from 'react';
import { api, ApiRequestError } from '../lib/api';
import { useAppConfig } from '../hooks/useConfig';
import { EMAIL_NOT_VERIFIED_CODE, type UserDTO } from '../../shared/api';
import EmailCodeForm from './EmailCodeForm';

interface AuthScreenProps {
  notice?: string | null;
  onAuthed: (user: UserDTO) => void;
}

type Mode = 'login' | 'register' | 'forgot';

/** 登录 / 注册 / 忘记密码页（Phase 3B：6 位邮箱验证码验证，密码登录；本地开发可通过环境变量关闭验证） */
export default function AuthScreen({ notice, onAuthed }: AuthScreenProps) {
  const { data: appConfig } = useAppConfig();
  const verificationRequired = appConfig?.emailVerificationRequired ?? true;
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  /** 登录发现邮箱未验证：记录邮箱并展示验证码验证入口 */
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setSuccess(null);
    setUnverifiedEmail(null);
    setVerifyCode('');
    setForgotSent(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setSuccess(null);
    setUnverifiedEmail(null);
    setBusy(true);

    if (mode === 'forgot') {
      try {
        await api.forgotPassword({ email });
        setForgotSent(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : '操作失败，请重试');
      } finally {
        setBusy(false);
      }
      return;
    }

    try {
      if (mode === 'login') {
        const user = await api.login({ email, password });
        onAuthed(user);
        return;
      }
      if (verificationRequired && code.trim().length !== 6) {
        setError('请先获取并填写 6 位邮箱验证码');
        setBusy(false);
        return;
      }
      // 注册：强制验证模式下携带 6 位邮箱验证码，校验通过即创建已验证账号并登录；本地免验证模式无需验证码
      const user = await api.register({
        email,
        password,
        username,
        ...(verificationRequired ? { code: code.trim() } : {}),
      });
      if (user.emailVerified) {
        onAuthed(user);
        return;
      }
      setUnverifiedEmail(email.trim());
      setBusy(false);
    } catch (err) {
      if (
        mode === 'login' &&
        err instanceof ApiRequestError &&
        err.code === EMAIL_NOT_VERIFIED_CODE
      ) {
        setUnverifiedEmail(email.trim());
        setVerifyCode('');
      } else {
        setError(err instanceof Error ? err.message : '操作失败，请重试');
      }
      setBusy(false);
    }
  };

  const verifyEmail = async (e: FormEvent) => {
    e.preventDefault();
    if (verifying || !unverifiedEmail) return;
    setError(null);
    setSuccess(null);
    if (verifyCode.trim().length !== 6) {
      setError('请填写 6 位邮箱验证码');
      return;
    }
    setVerifying(true);
    try {
      await api.verifyEmailCode({ email: unverifiedEmail.trim(), code: verifyCode.trim() });
      setSuccess('邮箱验证成功，请使用邮箱和密码登录');
      setUnverifiedEmail(null);
      setVerifyCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '邮箱验证失败');
    } finally {
      setVerifying(false);
    }
  };

  const inputClass =
    'w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none';

  const subtitle =
    mode === 'login'
      ? '登录你的账号，管理自己的机位库。'
      : mode === 'register'
        ? verificationRequired
          ? '注册新账号；填写邮箱验证码完成验证后即可登录使用。'
          : '注册新账号；当前未开启邮箱验证，注册后直接登录。'
        : '输入注册邮箱，我们会发送重置密码链接。';

  return (
    <div className="flex h-full w-full items-center justify-center overflow-y-auto bg-ink p-4">
      <div className="viewfinder w-full max-w-sm rounded-xl border border-line bg-panel p-6 shadow-2xl shadow-black/50">
        <span className="vf-b" />
        <p className="font-mono text-[10px] tracking-[0.25em] text-gold">SHUTTERMAP</p>
        <h1 className="mt-1 text-xl font-medium text-chalk">摄影机位工作台</h1>
        <p className="mt-1 text-xs leading-5 text-fog">{subtitle}</p>

        {notice && (
          <p className="mt-3 rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs text-gold">
            {notice}
          </p>
        )}
        {success && (
          <p className="mt-3 rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs leading-5 text-gold">
            {success}
          </p>
        )}

        {forgotSent ? (
          <div className="mt-4">
            <p className="rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs leading-5 text-gold">
              如果该邮箱已注册，我们已发送重置密码邮件，请查收（链接 30 分钟内有效，包括垃圾邮件）。
            </p>
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="mt-4 w-full rounded-md bg-gold px-4 py-2.5 text-sm font-medium text-ink transition-opacity hover:opacity-90"
            >
              返回登录
            </button>
          </div>
        ) : (
          <>
            <div className="mt-4 flex rounded-lg border border-line bg-white/[0.02] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`flex-1 rounded-md px-3 py-1.5 transition-colors ${
                  mode === 'login' ? 'bg-gold text-ink' : 'text-fog hover:text-chalk'
                }`}
              >
                登录
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`flex-1 rounded-md px-3 py-1.5 transition-colors ${
                  mode === 'register' ? 'bg-gold text-ink' : 'text-fog hover:text-chalk'
                }`}
              >
                注册
              </button>
            </div>

            <form onSubmit={(e) => void submit(e)} className="mt-4 flex flex-col gap-3">
              {mode === 'register' && (
                <label className="flex flex-col gap-1 text-xs text-fog">
                  用户名
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={30}
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="用于展示（2–30 字符）"
                    className={inputClass}
                  />
                </label>
              )}
              {mode === 'register' && verificationRequired ? (
                <EmailCodeForm
                  email={email}
                  onEmailChange={setEmail}
                  code={code}
                  onCodeChange={setCode}
                  disabled={busy}
                />
              ) : (
                <label className="flex flex-col gap-1 text-xs text-fog">
                  邮箱
                  <input
                    type="email"
                    required
                    maxLength={254}
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className={inputClass}
                  />
                </label>
              )}
              {mode !== 'forgot' && (
                <label className="flex flex-col gap-1 text-xs text-fog">
                  <span className="flex items-center justify-between">
                    密码
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-[11px] text-gold transition-opacity hover:opacity-80"
                      >
                        忘记密码？
                      </button>
                    )}
                  </span>
                  <input
                    type="password"
                    required
                    minLength={mode === 'register' ? 8 : 1}
                    maxLength={200}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? '至少 8 位' : '请输入密码'}
                    className={inputClass}
                  />
                </label>
              )}

              {error && (
                <p className="rounded-md border border-red-400/40 bg-red-400/10 px-3 py-2 text-xs text-red-300">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="mt-1 flex items-center justify-center gap-2 rounded-md bg-gold px-4 py-2.5 text-sm font-medium text-ink transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {busy && (
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border border-ink/30 border-t-ink" />
                )}
                {busy
                  ? '请稍候…'
                  : mode === 'login'
                    ? '登录'
                    : mode === 'register'
                      ? '注册'
                      : '发送重置邮件'}
              </button>
            </form>

            {unverifiedEmail && (
              <form onSubmit={(e) => void verifyEmail(e)} className="mt-4 flex flex-col gap-2.5">
                <p className="rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs leading-5 text-gold">
                  该邮箱尚未完成验证，请先获取邮箱验证码完成验证。
                </p>
                <EmailCodeForm
                  email={unverifiedEmail}
                  onEmailChange={(v) => setUnverifiedEmail(v)}
                  code={verifyCode}
                  onCodeChange={setVerifyCode}
                  disabled={verifying}
                />
                <button
                  type="submit"
                  disabled={verifying}
                  className="rounded-md border border-gold/50 px-3 py-2 text-xs text-gold transition-colors hover:bg-gold/10 disabled:opacity-50"
                >
                  {verifying ? '验证中…' : '验证邮箱'}
                </button>
              </form>
            )}

            {mode === 'forgot' && (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="mt-3 w-full rounded-md border border-line px-3 py-2 text-xs text-fog transition-colors hover:border-gold/50 hover:text-gold"
              >
                返回登录
              </button>
            )}
          </>
        )}

        <p className="mt-4 text-[11px] leading-5 text-fog">
          {verificationRequired
            ? '注册需填写邮箱验证码完成验证；登录使用邮箱和密码，忘记密码可通过邮箱自助重置。'
            : '当前未开启邮箱验证，注册后可直接登录；忘记密码可通过邮箱自助重置。'}
        </p>
      </div>
    </div>
  );
}
