import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Modal from './Modal';
import { api } from '../lib/api';

const fmtBytes = (n: number): string =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/** 备份管理浮层：立即备份（无变化提示）+ 备份列表 */
export default function BackupManager({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const backups = useQuery({ queryKey: ['backups'], queryFn: api.listBackups });
  const [notice, setNotice] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(false);

  const run = useMutation({
    mutationFn: api.createBackup,
    onSuccess: (result) => {
      void qc.invalidateQueries({ queryKey: ['backups'] });
      if (!result.changed) {
        setNotice('自上次备份以来没有变化，未创建新备份');
      } else {
        setNotice(
          `备份完成：${result.createdAt ? new Date(result.createdAt).toLocaleString() : ''} · ${fmtBytes(result.sizeBytes ?? 0)} · ${result.spotCount} 个机位`,
        );
      }
    },
    onError: (err) => setNotice(err instanceof Error ? `备份失败：${err.message}` : '备份失败'),
  });

  return (
    <Modal title="备份管理" eyebrow="BACKUP" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭"
          className="absolute right-3 top-3 rounded p-1.5 text-fog transition-colors hover:bg-white/5 hover:text-chalk"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              setNotice(null);
              run.mutate();
            }}
            disabled={run.isPending}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-gold px-4 py-2.5 text-sm font-medium text-ink transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {run.isPending ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border border-ink/30 border-t-ink" />
            ) : (
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M12 3v12m0 0l-4-4m4 4l4-4" />
                <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
              </svg>
            )}
            {run.isPending ? '备份中…' : '立即备份'}
          </button>
          <button
            type="button"
            onClick={() => setShowNotes((v) => !v)}
            aria-expanded={showNotes}
            className="flex items-center gap-1 self-start text-[11px] text-fog transition-colors hover:text-chalk"
          >
            <svg
              viewBox="0 0 24 24"
              className={`h-3 w-3 transition-transform ${showNotes ? 'rotate-90' : ''}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 6l6 6-6 6" />
            </svg>
            备份与恢复说明
          </button>
          {showNotes && (
            <div className="flex flex-col gap-2 text-[11px] leading-5 text-fog">
              <p>备份到项目 backups/ 目录：数据库完整副本 + 图片硬链接（不占双倍空间）</p>
              <div className="rounded-md border border-line bg-white/[0.02] px-3 py-2.5">
                <p>
                  超过 20 份自动清理最旧；恢复方式见 docs/DEPLOYMENT.md（把备份里的 shuttermap.db 与 media/
                  拷回 data/）。
                </p>
              </div>
            </div>
          )}
        </div>

        {notice && (
          <p className="rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs leading-5 text-gold">
            {notice}
          </p>
        )}

        <div>
          <p className="mb-1.5 text-xs text-fog">历史备份（新 → 旧）</p>
          {backups.isPending && <p className="text-xs text-fog">读取中…</p>}
          {backups.data && backups.data.length === 0 && (
            <p className="rounded-md border border-dashed border-line px-3 py-4 text-center text-xs text-fog">
              还没有备份，点击上方按钮创建第一份
            </p>
          )}
          <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
            {backups.data?.map((b) => (
              <li
                key={b.name}
                className="flex items-center justify-between rounded-md border border-line bg-white/[0.03] px-3 py-2 text-xs"
              >
                <span className="font-mono text-chalk">{b.name}</span>
                <span className="shrink-0 pl-3 font-mono text-fog">
                  {b.spotCount} 机位 · {fmtBytes(b.sizeBytes)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Modal>
  );
}
