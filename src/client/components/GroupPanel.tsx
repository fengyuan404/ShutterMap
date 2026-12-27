import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Modal from './Modal';
import { api } from '../lib/api';
import { useAuth } from '../hooks/useAuth';
import type { GroupDTO, GroupInviteDTO, GroupMemberDTO } from '../../shared/api';

const ROLE_ZH: Record<string, string> = { owner: '群主', admin: '管理员', member: '成员' };

/** 我的组：创建组 / 邀请码加入 / 成员与角色管理 / 邀请码生成 / 退组与删组 */
export default function GroupPanel({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [invite, setInvite] = useState<GroupInviteDTO | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const groupsQuery = useQuery({ queryKey: ['groups'], queryFn: api.listGroups });
  const detailQuery = useQuery({
    queryKey: ['groups', selectedId],
    queryFn: () => api.getGroup(selectedId as string),
    enabled: selectedId != null,
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['groups'] });
    void qc.invalidateQueries({ queryKey: ['spots'] });
  };

  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请重试');
    } finally {
      setBusy(null);
    }
  };

  const createGroup = (e: FormEvent) => {
    e.preventDefault();
    void run('create', async () => {
      const g = await api.createGroup({ name: groupName.trim(), description: groupDesc.trim() });
      setGroupName('');
      setGroupDesc('');
      invalidateAll();
      setSelectedId(g.id);
      setMessage('群组已创建');
    });
  };

  const redeem = (e: FormEvent) => {
    e.preventDefault();
    void run('redeem', async () => {
      const g = await api.redeemInvite(joinCode.trim());
      setJoinCode('');
      invalidateAll();
      setSelectedId(g.id);
      setMessage(`已加入群组「${g.name}」`);
    });
  };

  const openGroup = (g: GroupDTO) => {
    setSelectedId(g.id);
    setInvite(null);
    setConfirmDelete(false);
    setConfirmLeave(false);
    setError(null);
    setMessage(null);
  };

  const backToList = () => {
    setSelectedId(null);
    setInvite(null);
    setConfirmDelete(false);
    setConfirmLeave(false);
    setError(null);
  };

  const inputClass =
    'w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none';

  const detail = detailQuery.data;
  const myRole = detail?.group.myRole ?? 'member';

  return (
    <Modal title="我的组" eyebrow="GROUPS" onClose={onClose}>
      {selectedId && detail ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <button
                type="button"
                onClick={backToList}
                className="text-[11px] text-fog transition-colors hover:text-chalk"
              >
                ← 返回组列表
              </button>
              <h3 className="mt-1 truncate text-base font-medium text-chalk">{detail.group.name}</h3>
              {detail.group.description && (
                <p className="mt-0.5 text-xs text-fog">{detail.group.description}</p>
              )}
              <p className="mt-1 font-mono text-[11px] text-fog">
                {detail.members.length} 位成员 · 我的角色：{ROLE_ZH[detail.group.myRole]}
              </p>
            </div>
          </div>

          {(myRole === 'owner' || myRole === 'admin') && (
            <div className="rounded-lg border border-line bg-white/[0.02] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-fog">邀请成员</span>
                <button
                  type="button"
                  disabled={busy != null}
                  onClick={() =>
                    void run('invite', async () => {
                      const created = await api.createGroupInvite(detail.group.id);
                      setInvite(created);
                    })
                  }
                  className="rounded-md border border-gold/50 px-2.5 py-1 text-xs text-gold transition-colors hover:bg-gold/10 disabled:opacity-50"
                >
                  {busy === 'invite' ? '生成中…' : '生成邀请码'}
                </button>
              </div>
              {invite && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-gold/30 bg-gold/5 px-3 py-2">
                  <code className="break-all font-mono text-sm text-gold">{invite.code}</code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(invite.code).then(
                        () => setMessage('邀请码已复制'),
                        () => setError('复制失败，请手动选择邀请码'),
                      );
                    }}
                    className="rounded border border-line px-2 py-0.5 text-[11px] text-fog hover:text-chalk"
                  >
                    复制
                  </button>
                  <span className="w-full text-[10px] text-fog">
                    有效期至 {invite.expiresAt ? new Date(invite.expiresAt).toLocaleString() : '长期'}
                    {invite.maxUses != null ? ` · 最多 ${invite.maxUses} 次` : ' · 不限次数'}
                  </span>
                </div>
              )}
              <p className="mt-1.5 text-[10px] leading-4 text-fog">
                组员可在「分享到组」中分享自己的机位；邀请码可发给朋友自行加入。
              </p>
            </div>
          )}

          <div>
            <p className="mb-1.5 text-xs text-fog">成员（{detail.members.length}）</p>
            <ul className="flex flex-col gap-1">
              {detail.members.map((m: GroupMemberDTO) => {
                const isSelf = m.userId === user.id;
                const canRemove =
                  m.role !== 'owner' &&
                  !isSelf &&
                  (myRole === 'owner' || (myRole === 'admin' && m.role === 'member'));
                return (
                  <li
                    key={m.userId}
                    className="flex items-center gap-2 rounded-md border border-line bg-white/[0.02] px-2.5 py-2 text-xs"
                  >
                    <span className="min-w-0 flex-1 truncate text-chalk">
                      {m.username}
                      {isSelf ? '（我）' : ''}
                    </span>
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${
                        m.role === 'owner'
                          ? 'border-gold/50 bg-gold/10 text-gold'
                          : m.role === 'admin'
                            ? 'border-area/40 bg-area/10 text-area'
                            : 'border-line text-fog'
                      }`}
                    >
                      {ROLE_ZH[m.role]}
                    </span>
                    {myRole === 'owner' && m.role !== 'owner' && (
                      <button
                        type="button"
                        disabled={busy != null}
                        onClick={() =>
                          void run(`role-${m.userId}`, async () => {
                            await api.setGroupMemberRole(detail.group.id, m.userId, {
                              role: m.role === 'admin' ? 'member' : 'admin',
                            });
                            invalidateAll();
                          })
                        }
                        className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10px] text-fog hover:text-chalk disabled:opacity-50"
                      >
                        {m.role === 'admin' ? '设为成员' : '设为管理员'}
                      </button>
                    )}
                    {canRemove && (
                      <button
                        type="button"
                        disabled={busy != null}
                        onClick={() =>
                          void run(`remove-${m.userId}`, async () => {
                            await api.removeGroupMember(detail.group.id, m.userId);
                            invalidateAll();
                          })
                        }
                        className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10px] text-fog hover:border-red-400/50 hover:text-red-300 disabled:opacity-50"
                      >
                        移出
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          {message && (
            <p className="rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs text-gold">
              {message}
            </p>
          )}
          {error && (
            <p className="rounded-md border border-red-400/40 bg-red-400/10 px-3 py-2 text-xs text-red-300">
              {error}
            </p>
          )}

          {myRole === 'owner' ? (
            <div className="border-t border-line pt-3">
              {confirmDelete ? (
                <div className="flex items-center gap-2">
                  <span className="flex-1 text-xs text-red-300">删除群组会解除所有分享，确认？</span>
                  <button
                    type="button"
                    disabled={busy != null}
                    onClick={() =>
                      void run('delete', async () => {
                        await api.deleteGroup(detail.group.id);
                        invalidateAll();
                        backToList();
                        setMessage('群组已删除');
                      })
                    }
                    className="rounded-md border border-red-400/60 bg-red-400/10 px-2.5 py-1 text-xs text-red-300"
                  >
                    确认删除
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="text-xs text-fog hover:text-chalk"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="rounded-md border border-line px-3 py-1.5 text-xs text-fog transition-colors hover:border-red-400/50 hover:text-red-300"
                >
                  删除群组
                </button>
              )}
            </div>
          ) : (
            <div className="border-t border-line pt-3">
              {confirmLeave ? (
                <div className="flex items-center gap-2">
                  <span className="flex-1 text-xs text-fog">退出后将无法查看本组共享机位，确认？</span>
                  <button
                    type="button"
                    disabled={busy != null}
                    onClick={() =>
                      void run('leave', async () => {
                        await api.leaveGroup(detail.group.id);
                        invalidateAll();
                        backToList();
                        setMessage('已退出群组');
                      })
                    }
                    className="rounded-md border border-red-400/60 bg-red-400/10 px-2.5 py-1 text-xs text-red-300"
                  >
                    确认退出
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(false)}
                    className="text-xs text-fog hover:text-chalk"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmLeave(true)}
                  className="rounded-md border border-line px-3 py-1.5 text-xs text-fog transition-colors hover:border-red-400/50 hover:text-red-300"
                >
                  退出群组
                </button>
              )}
            </div>
          )}
        </div>
      ) : selectedId && detailQuery.isPending ? (
        <p className="text-xs text-fog">读取群组信息中…</p>
      ) : selectedId && detailQuery.isError ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-red-300">读取失败：{detailQuery.error.message}</p>
          <button type="button" onClick={backToList} className="self-start text-xs text-gold">
            ← 返回组列表
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <form onSubmit={createGroup} className="flex flex-col gap-2">
            <p className="text-xs text-fog">创建群组</p>
            <input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              required
              maxLength={60}
              placeholder="群组名称（必填）"
              className={inputClass}
            />
            <input
              value={groupDesc}
              onChange={(e) => setGroupDesc(e.target.value)}
              maxLength={300}
              placeholder="简介（可选）"
              className={inputClass}
            />
            <button
              type="submit"
              disabled={busy != null || groupName.trim().length === 0}
              className="rounded-md bg-gold px-3 py-2 text-sm font-medium text-ink transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy === 'create' ? '创建中…' : '创建群组'}
            </button>
          </form>

          <form onSubmit={redeem} className="flex gap-2 border-t border-line pt-3">
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              required
              minLength={4}
              placeholder="输入邀请码加入群组"
              className={inputClass}
            />
            <button
              type="submit"
              disabled={busy != null || joinCode.trim().length < 4}
              className="shrink-0 rounded-md border border-gold/50 px-3 py-2 text-xs text-gold transition-colors hover:bg-gold/10 disabled:opacity-50"
            >
              {busy === 'redeem' ? '加入中…' : '加入'}
            </button>
          </form>

          {message && (
            <p className="rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs text-gold">
              {message}
            </p>
          )}
          {error && (
            <p className="rounded-md border border-red-400/40 bg-red-400/10 px-3 py-2 text-xs text-red-300">
              {error}
            </p>
          )}

          <div>
            <p className="mb-1.5 text-xs text-fog">我加入的群组</p>
            {groupsQuery.isPending && <p className="text-xs text-fog">读取中…</p>}
            {groupsQuery.data && groupsQuery.data.length === 0 && (
              <p className="rounded-md border border-dashed border-line px-3 py-4 text-center text-xs text-fog">
                还没有加入任何群组；可以创建一个，或用邀请码加入
              </p>
            )}
            <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
              {groupsQuery.data?.map((g) => (
                <li key={g.id}>
                  <button
                    type="button"
                    onClick={() => openGroup(g)}
                    className="flex w-full items-center gap-2 rounded-md border border-line bg-white/[0.02] px-3 py-2 text-left text-xs transition-colors hover:border-gold/50"
                  >
                    <span className="min-w-0 flex-1 truncate text-chalk">{g.name}</span>
                    <span className="shrink-0 font-mono text-[10px] text-fog">
                      {g.memberCount} 人 · {ROLE_ZH[g.myRole]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Modal>
  );
}
