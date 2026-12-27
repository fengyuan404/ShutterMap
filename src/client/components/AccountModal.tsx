import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Modal from './Modal';
import { api } from '../lib/api';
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

  const inputClass =
    'w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none';

  return (
    <Modal title="账号" eyebrow="ACCOUNT" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="rounded-lg border border-line bg-white/[0.02] px-3 py-2.5">
          <p className="text-sm text-chalk">{user.username}</p>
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
