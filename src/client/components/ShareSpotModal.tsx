import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Modal from './Modal';
import { api } from '../lib/api';
import type { SpotDTO } from '../../shared/api';

/** 分享机位到组（仅所有者）：组员可查看（压缩图，无原图）+ 修改自己的拍摄状态 */
export default function ShareSpotModal({ spot, onClose }: { spot: SpotDTO; onClose: () => void }) {
  const qc = useQueryClient();
  const groupsQuery = useQuery({ queryKey: ['groups'], queryFn: api.listGroups });
  const [sharedIds, setSharedIds] = useState<Set<string>>(
    () => new Set(spot.sharedGroups.map((g) => g.id)),
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async (groupId: string) => {
    if (busyId) return;
    setBusyId(groupId);
    setError(null);
    const isShared = sharedIds.has(groupId);
    try {
      if (isShared) {
        await api.unshareSpot(spot.id, groupId);
        setSharedIds((prev) => {
          const next = new Set(prev);
          next.delete(groupId);
          return next;
        });
      } else {
        await api.shareSpot(spot.id, groupId);
        setSharedIds((prev) => new Set(prev).add(groupId));
      }
      void qc.invalidateQueries({ queryKey: ['spots'] });
      void qc.invalidateQueries({ queryKey: ['groups'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请重试');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Modal title="分享到组" eyebrow="SHARE" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="rounded-lg border border-line bg-white/[0.02] px-3 py-2.5">
          <p className="text-sm text-chalk">{spot.name || '未命名机位'}</p>
          <p className="mt-1 text-[11px] leading-5 text-fog">
            组员可查看该机位（仅压缩图，不提供原图）并维护各自的拍摄状态；只有你（发布者）可以修改位置与参数。
          </p>
        </div>

        {groupsQuery.isPending && <p className="text-xs text-fog">读取群组中…</p>}
        {groupsQuery.data && groupsQuery.data.length === 0 && (
          <p className="rounded-md border border-dashed border-line px-3 py-4 text-center text-xs text-fog">
            你还没有加入任何群组。先到「账号 → 我的组」创建群组或输入邀请码加入。
          </p>
        )}
        <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
          {groupsQuery.data?.map((g) => {
            const on = sharedIds.has(g.id);
            return (
              <li key={g.id}>
                <button
                  type="button"
                  disabled={busyId != null}
                  onClick={() => void toggle(g.id)}
                  aria-pressed={on}
                  className={`flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors disabled:opacity-60 ${
                    on
                      ? 'border-gold/60 bg-gold/10 text-gold'
                      : 'border-line bg-white/[0.02] text-fog hover:text-chalk'
                  }`}
                >
                  <span
                    className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${
                      on ? 'border-gold bg-gold text-ink' : 'border-fog/50'
                    }`}
                  >
                    {on && (
                      <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                        <path d="M5 12l5 5 9-10" />
                      </svg>
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-chalk">{g.name}</span>
                  <span className="shrink-0 font-mono text-[10px] text-fog">
                    {busyId === g.id ? '处理中…' : on ? '已分享' : '未分享'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {error && (
          <p className="rounded-md border border-red-400/40 bg-red-400/10 px-3 py-2 text-xs text-red-300">
            {error}
          </p>
        )}
        <p className="text-[11px] leading-5 text-fog">
          勾选即分享到该组；再次点击取消分享。组内「管理员/群主」也可以从本组移除分享。
        </p>
      </div>
    </Modal>
  );
}
