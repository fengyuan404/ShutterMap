import { useState } from 'react';
import Modal from './Modal';
import { api } from '../lib/api';

interface ExportPanelProps {
  onClose: () => void;
  /** 当前筛选命中的未删除机位 id（导出永远不含回收站条目） */
  filteredIds: string[];
  /** 全部未删除机位数 */
  totalCount: number;
  /** 是否有筛选条件（决定默认范围；回收站模式下强制「全部」） */
  hasFilter: boolean;
}

/** 导出机位浮层（§7.14）：范围二选一 + 文件夹 + fetch+blob 下载（能拿到 400 错误文案）；
 *  模板字段与上传/查看说明收纳为点击展开的折叠区（2026-11-29 用户反馈：常显太占空间） */
export default function ExportPanel({ onClose, filteredIds, totalCount, hasFilter }: ExportPanelProps) {
  const [scope, setScope] = useState<'filtered' | 'all'>(hasFilter ? 'filtered' : 'all');
  const [folder, setFolder] = useState('ShutterMap');
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(false);

  const count = scope === 'filtered' ? filteredIds.length : totalCount;

  const download = async () => {
    if (count === 0 || downloading) return;
    setDownloading(true);
    setNotice(null);
    try {
      const trimmed = folder.trim();
      const { blob, filename } = await api.downloadExport({
        format: 'amap',
        ids: scope === 'filtered' ? filteredIds : undefined,
        folder: trimmed || undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(`已生成 ${filename}（${count} 个机位）——到 wia.amap.com「地图标记」批量导入上传`);
    } catch (err) {
      setNotice(err instanceof Error ? `导出失败：${err.message}` : '导出失败，请重试');
    } finally {
      setDownloading(false);
    }
  };

  const scopeOption = (value: 'filtered' | 'all', label: string, sub: string) => (
    <button
      type="button"
      onClick={() => setScope(value)}
      className={`flex-1 rounded-md border px-3 py-2 text-left transition-colors ${
        scope === value
          ? 'border-gold/60 bg-gold/15 text-chalk'
          : 'border-line bg-white/[0.03] text-fog hover:text-chalk'
      }`}
    >
      <span className="block text-xs">{label}</span>
      <span className="mt-0.5 block font-mono text-[11px] text-gold">{sub}</span>
    </button>
  );

  return (
    <Modal title="导出机位" eyebrow="EXPORT" onClose={onClose}>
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

        <div>
          <p className="mb-1.5 text-xs text-fog">导出范围（不含回收站机位）</p>
          <div className="flex gap-2">
            {scopeOption('filtered', '当前筛选命中', `${filteredIds.length} 个机位`)}
            {scopeOption('all', '全部机位', `${totalCount} 个`)}
          </div>
        </div>

        <div>
          <label htmlFor="export-folder" className="mb-1.5 block text-xs text-fog">
            文件夹（高德里按此分组，支持「一级/二级」多级；留空不分组）
          </label>
          <input
            id="export-folder"
            type="text"
            value={folder}
            maxLength={120}
            placeholder="ShutterMap"
            onChange={(e) => setFolder(e.target.value)}
            className="w-full rounded-md border border-line bg-white/[0.03] px-3 py-2 text-sm text-chalk outline-none placeholder:text-fog/60 focus:border-gold/50"
          />
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void download()}
            disabled={count === 0 || downloading}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-gold px-4 py-2.5 text-sm font-medium text-ink transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {downloading ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border border-ink/30 border-t-ink" />
            ) : (
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M12 15V3m0 0L8 7m4-4l4 4" />
                <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
              </svg>
            )}
            {downloading ? '生成中…' : count > 0 ? `生成并下载 · ${count} 个机位` : '没有可导出的机位'}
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
            模板与使用说明
          </button>
          {showNotes && (
            <div className="flex flex-col gap-2 text-[11px] leading-5 text-fog">
              <p>
                高德「地图标记」批量导入模板（xlsx）：坐标已转 GCJ-02，颜色 = 拍摄状态（蓝 未去 / 青 去过 /
                金 已出片），朝向、焦段、备注写入描述列。
              </p>
              <div className="rounded-md border border-line bg-white/[0.02] px-3 py-2.5">
                <p>
                  上传：电脑打开{' '}
                  <a
                    href="https://wia.amap.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-gold hover:underline"
                  >
                    wia.amap.com
                  </a>{' '}
                  → 登录高德账号 → 顶部「批量导入」→ 上传下载的文件。
                </p>
                <p className="mt-1">查看：手机高德 App 内的「地图标记」小程序；点标记可发起导航。</p>
                <p className="mt-1">重复导入不会覆盖旧标记：按文件夹分批管理，旧的在该工具内删除即可。</p>
              </div>
            </div>
          )}
        </div>

        {notice && (
          <p className="rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs leading-5 text-gold">
            {notice}
          </p>
        )}
      </div>
    </Modal>
  );
}
