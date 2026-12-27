import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Modal from './Modal';
import { api } from '../lib/api';
import { useAppConfig } from '../hooks/useConfig';
import { useAuth } from '../hooks/useAuth';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** 账号面板：用户信息 / 备份我的数据（本地 ZIP）/ 修改密码 / 退出登录 */
export default function AccountModal({
  onClose,
  onOpenGroups,
}: {
  onClose: () => void;
  onOpenGroups: () => void;
}) {
  const { user, logout, changePassword } = useAuth();
  const { data: appConfig } = useAppConfig();
  const verificationRequired = appConfig?.emailVerificationRequired ?? true;
  const qc = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [importing, setImporting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changing, setChanging] = useState(false);
  const [showEmail, setShowEmail] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [changingEmail, setChangingEmail] = useState(false);

  const backup = async () => {
    if (backingUp) return;
    setMessage(null);
    setError(null);
    setBackingUp(true);
    try {
      const { blob, filename } = await api.downloadMyBackup();
      triggerDownload(blob, filename);
      setMessage(`已下载备份：${filename}（${(blob.size / 1024 / 1024).toFixed(1)} MB）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '备份下载失败');
    } finally {
      setBackingUp(false);
    }
  };

  const importBackup = async (file: File) => {
    if (importing) return;
    setMessage(null);
    setError(null);
    setImporting(true);
    try {
      const result = await api.importMyBackup(file);
      void qc.invalidateQueries({ queryKey: ['spots'] });
      setMessage(
        `已导入 ${result.imported.spots} 个机位、${result.imported.photos} 张样张` +
          (result.warnings.length ? `（${result.warnings.length} 条警告）` : ''),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入备份失败');
    } finally {
      setImporting(false);
    }
  };

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (changing) return;
    setMessage(null);
    setError(null);
    if (newPassword.length < 8) {
      setError('新密码至少 8 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('两次输入的新密码不一致');
      return;
    }
    setChanging(true);
    try {
      await changePassword(currentPassword, newPassword);
      // 成功后 AuthGate 已切回登录页，本组件随应用卸载
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改密码失败');
      setChanging(false);
    }
  };

  const submitEmailChange = async (e: FormEvent) => {
    e.preventDefault();
    if (changingEmail) return;
    setMessage(null);
    setError(null);
    const target = newEmail.trim();
    if (!target) {
      setError('请输入新邮箱');
      return;
    }
    if (target.toLowerCase() === user.email.toLowerCase()) {
      setError('新邮箱与当前邮箱相同');
      return;
    }
    setChangingEmail(true);
    try {
      await api.requestEmailChange({ newEmail: target, currentPassword: emailPassword });
      setMessage(
        `确认邮件已发送至 ${target}，请在 24 小时内点击链接确认；确认后需用新邮箱重新登录。`,
      );
      setNewEmail('');
      setEmailPassword('');
      setShowEmail(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改邮箱失败');
    } finally {
      setChangingEmail(false);
    }
  };

  const inputClass =
    'w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none';

  return (
    <Modal title="账号" eyebrow="ACCOUNT" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="rounded-lg border border-line bg-white/[0.02] px-3 py-2.5">
          <div className="flex items-center gap-2">
            <p className="text-sm text-chalk">{user.username}</p>
            {verificationRequired && (
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] ${
                  user.emailVerified ? 'bg-gold/15 text-gold' : 'bg-red-400/15 text-red-300'
                }`}
              >
                {user.emailVerified ? '邮箱已验证' : '邮箱未验证'}
              </span>
            )}
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-fog">{user.email}</p>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void backup()}
            disabled={backingUp}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-gold px-4 py-2.5 text-sm font-medium text-ink transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {backingUp && (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border border-ink/30 border-t-ink" />
            )}
            {backingUp ? '正在打包…' : '备份我的数据（下载到本地）'}
          </button>
          <p className="text-[11px] leading-5 text-fog">
            备份 ZIP 包含你的机位元数据（含坐标）与图片：原图按上传原样打包，不二次压缩、不移除 EXIF/GPS；服务器不保存备份文件。
          </p>
          <label
            className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-line px-4 py-2 text-xs text-chalk transition-colors hover:border-gold/50 hover:text-gold ${
              importing ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            {importing && (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border border-current border-t-transparent" />
            )}
            {importing ? '正在导入…' : '导入备份（选择 ZIP）'}
            <input
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              disabled={importing}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void importBackup(file);
              }}
            />
          </label>
          <p className="text-[11px] leading-5 text-fog">
            导入会恢复为当前账号下的新机位/照片（不覆盖已有数据；不包含回收站与组分享）。
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenGroups();
          }}
          className="w-full rounded-md border border-line px-4 py-2 text-xs text-chalk transition-colors hover:border-gold/50 hover:text-gold"
        >
          我的组（创建 / 邀请成员 / 分享管理）
        </button>

        <div className="border-t border-line pt-3">
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-expanded={showPassword}
            className="flex items-center gap-1 text-xs text-fog transition-colors hover:text-chalk"
          >
            <svg
              viewBox="0 0 24 24"
              className={`h-3 w-3 transition-transform ${showPassword ? 'rotate-90' : ''}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 6l6 6-6 6" />
            </svg>
            修改密码
          </button>
          {showPassword && (
            <form onSubmit={(e) => void submitPassword(e)} className="mt-3 flex flex-col gap-2.5">
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="当前密码"
                className={inputClass}
              />
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="新密码（至少 8 位）"
                className={inputClass}
              />
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="再次输入新密码"
                className={inputClass}
              />
              <button
                type="submit"
                disabled={changing}
                className="rounded-md border border-gold/50 px-3 py-2 text-xs text-gold transition-colors hover:bg-gold/10 disabled:opacity-50"
              >
                {changing ? '修改中…' : '确认修改密码（所有设备将重新登录）'}
              </button>
            </form>
          )}
        </div>

        <div className="border-t border-line pt-3">
          <button
            type="button"
            onClick={() => setShowEmail((v) => !v)}
            aria-expanded={showEmail}
            className="flex items-center gap-1 text-xs text-fog transition-colors hover:text-chalk"
          >
            <svg
              viewBox="0 0 24 24"
              className={`h-3 w-3 transition-transform ${showEmail ? 'rotate-90' : ''}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 6l6 6-6 6" />
            </svg>
            修改邮箱
          </button>
          {showEmail && (
            <form onSubmit={(e) => void submitEmailChange(e)} className="mt-3 flex flex-col gap-2.5">
              <input
                type="email"
                required
                maxLength={254}
                autoComplete="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="新邮箱"
                className={inputClass}
              />
              <input
                type="password"
                required
                autoComplete="current-password"
                value={emailPassword}
                onChange={(e) => setEmailPassword(e.target.value)}
                placeholder="当前密码（确认身份）"
                className={inputClass}
              />
              <p className="text-[11px] leading-5 text-fog">
                点击提交后会向新邮箱发送确认链接（24 小时内有效）；确认后邮箱才生效，并需使用新邮箱重新登录。
              </p>
              <button
                type="submit"
                disabled={changingEmail}
                className="rounded-md border border-gold/50 px-3 py-2 text-xs text-gold transition-colors hover:bg-gold/10 disabled:opacity-50"
              >
                {changingEmail ? '发送中…' : '发送确认邮件到新邮箱'}
              </button>
            </form>
          )}
        </div>

        {message && (
          <p className="rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs leading-5 text-gold">
            {message}
          </p>
        )}
        {error && (
          <p className="rounded-md border border-red-400/40 bg-red-400/10 px-3 py-2 text-xs leading-5 text-red-300">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={() => {
            onClose();
            void logout();
          }}
          className="rounded-md border border-line px-3 py-2 text-xs text-fog transition-colors hover:border-red-400/50 hover:text-red-300"
        >
          退出登录
        </button>
      </div>
    </Modal>
  );
}
