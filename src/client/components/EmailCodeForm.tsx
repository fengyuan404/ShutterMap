import { useEffect, useState } from 'react';
import { api } from '../lib/api';

const inputClass =
  'w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none';

interface EmailCodeFormProps {
  email: string;
  onEmailChange?: (value: string) => void;
  emailReadOnly?: boolean;
  code: string;
  onCodeChange: (value: string) => void;
  disabled?: boolean;
}

/**
 * 邮箱验证码输入组（2026-12-28 起）：邮箱输入框旁「获取验证码」按钮 + 下方 6 位验证码输入框。
 * 注册/未验证账号验证共用；60 秒重发倒计时与服务端冷却一致。
 */
export default function EmailCodeForm({
  email,
  onEmailChange,
  emailReadOnly = false,
  code,
  onCodeChange,
  disabled = false,
}: EmailCodeFormProps) {
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const sendCode = async () => {
    if (sending || cooldown > 0 || disabled) return;
    setError(null);
    const target = email.trim();
    if (!target) {
      setError('请先填写邮箱');
      return;
    }
    setSending(true);
    try {
      await api.sendEmailCode({ email: target });
      setSent(true);
      setCooldown(60);
    } catch (err) {
      setError(err instanceof Error ? err.message : '验证码发送失败，请稍后重试');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <label className="flex flex-col gap-1 text-xs text-fog">
        邮箱
        <div className="flex gap-2">
          <input
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            readOnly={emailReadOnly}
            value={email}
            onChange={(e) => {
              onEmailChange?.(e.target.value);
              setSent(false);
            }}
            placeholder="you@example.com"
            className={`${inputClass} min-w-0 flex-1`}
          />
          <button
            type="button"
            onClick={() => void sendCode()}
            disabled={disabled || sending || cooldown > 0 || !email.trim()}
            className="shrink-0 rounded-md border border-gold/50 px-3 py-2 text-xs text-gold transition-colors hover:bg-gold/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cooldown > 0 ? `${cooldown}s 后重发` : sending ? '发送中…' : '获取验证码'}
          </button>
        </div>
      </label>
      {sent && (
        <p className="rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs leading-5 text-gold">
          验证码已发送至 {email.trim()}（10 分钟内有效），请查收邮件并填写。
        </p>
      )}
      {error && (
        <p className="rounded-md border border-red-400/40 bg-red-400/10 px-3 py-2 text-xs leading-5 text-red-300">
          {error}
        </p>
      )}
      <label className="flex flex-col gap-1 text-xs text-fog">
        验证码
        <input
          type="text"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={6}
          value={code}
          onChange={(e) => onCodeChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="6 位邮箱验证码"
          className={inputClass}
        />
      </label>
    </>
  );
}
