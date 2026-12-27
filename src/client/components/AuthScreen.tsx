import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import type { UserDTO } from '../../shared/api';

interface AuthScreenProps {
  notice?: string | null;
  onAuthed: (user: UserDTO) => void;
}

/** 登录 / 注册页（Phase 1：邮箱 + 密码 + 用户名；开放注册，邮箱验证暂未开放） */
export default function AuthScreen({ notice, onAuthed }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const user =
        mode === 'login'
          ? await api.login({ email, password })
          : await api.register({ email, password, username });
      onAuthed(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请重试');
      setBusy(false);
    }
  };

  const inputClass =
    'w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none';

  return (
    <div className="flex h-full w-full items-center justify-center overflow-y-auto bg-ink p-4">
      <div className="viewfinder w-full max-w-sm rounded-xl border border-line bg-panel p-6 shadow-2xl shadow-black/50">
        <span className="vf-b" />
        <p className="font-mono text-[10px] tracking-[0.25em] text-gold">SHUTTERMAP</p>
        <h1 className="mt-1 text-xl font-medium text-chalk">摄影机位工作台</h1>
        <p className="mt-1 text-xs leading-5 text-fog">
          {mode === 'login' ? '登录你的账号，管理自己的机位库。' : '注册新账号；每人数据独立隔离。'}
        </p>

        {notice && (
          <p className="mt-3 rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs text-gold">
            {notice}
          </p>
        )}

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
          <label className="flex flex-col gap-1 text-xs text-fog">
            密码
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
            {busy ? '请稍候…' : mode === 'login' ? '登录' : '注册并登录'}
          </button>
        </form>

        <p className="mt-4 text-[11px] leading-5 text-fog">
          邮箱验证与自助找回密码暂未开放；忘记密码请联系管理员重置。
        </p>
      </div>
    </div>
  );
}
