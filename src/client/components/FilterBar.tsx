import { useState } from 'react';
import { DIRECTION_SECTORS, SPOT_KINDS, VISIT_STATUSES } from '../../shared/types';
import type { DirectionSector, FilterQuery, SpotKind, VisitStatus } from '../../shared/types';

const SECTOR_ZH: Record<DirectionSector, string> = {
  N: '北',
  NE: '东北',
  E: '东',
  SE: '东南',
  S: '南',
  SW: '西南',
  W: '西',
  NW: '西北',
};

const VISIT_STATUS_ZH: Record<VisitStatus, string> = {
  unvisited: '未去',
  visited: '去过未出片',
  shot: '已出片',
};

const SPOT_KIND_ZH: Record<SpotKind, string> = {
  spot: '机位',
  area: '区域',
};

const BANDS: Array<{ value: NonNullable<FilterQuery['focalBand']>; label: string }> = [
  { value: 'wide', label: '广角 ≤35' },
  { value: 'standard', label: '标准 24–70' },
  { value: 'tele', label: '长焦 ≥70' },
  { value: 'supertele', label: '超长焦 ≥200' },
];

export type SourceScope = 'all' | 'mine' | 'shared';

const SOURCE_SCOPE_ZH: Record<SourceScope, string> = {
  all: '全部',
  mine: '我的',
  shared: '共享',
};

interface FilterBarProps {
  value: FilterQuery;
  allTags: string[];
  /** 标记类型计数（§7.16）：chips 上的「机位 N / 区域 M」 */
  kindCounts: Record<SpotKind, number>;
  /** 探索机位计数（§7.17）：布尔开关 chip 上的「探索 N」 */
  exploreCount: number;
  /** 拍摄状态计数（队列③拍板：统计行只在筛选模式下显示——随本面板呈现；App 侧已按类型筛选联动） */
  visitCounts: Record<VisitStatus, number>;
  onChange: (next: FilterQuery) => void;
  /** 来源筛选（Phase 2）：全部 / 我的 / 共享；回收站模式不传（不显示该行） */
  sourceScope?: SourceScope;
  onSourceScopeChange?: (scope: SourceScope) => void;
  sourceCounts?: Record<SourceScope, number>;
}

const chip = (active: boolean) =>
  `rounded border px-2 py-1 text-xs transition-colors ${
    active
      ? 'border-gold/60 bg-gold/15 text-gold'
      : 'border-line text-fog hover:border-fog/40 hover:text-chalk'
  }`;

/** 检索筛选面板（§2.1）：标记类型 + 拍摄状态统计/多选（队列③）+ 朝向扇区 / 焦段容差 / 快捷档 / 标签 / 关键词，条件间 AND */
export default function FilterBar({
  value,
  allTags,
  kindCounts,
  exploreCount,
  visitCounts,
  onChange,
  sourceScope,
  onSourceScopeChange,
  sourceCounts,
}: FilterBarProps) {
  /** 定焦模式（2026-11-08 用户澄清）：勾选后目标焦段收为**单值**（focalMin=focalMax），
   * 不是筛掉变焦机位——机位匹配仍是区间交集，只是查询区间从「范围」变成「单点 + 最长端容差」。
   * 初始值由已有筛选推导：两端相等即视为定焦模式。 */
  const [primeMode, setPrimeMode] = useState(
    () => value.focalMin != null && value.focalMin === value.focalMax,
  );

  const togglePrimeMode = (checked: boolean) => {
    setPrimeMode(checked);
    if (!checked) return;
    // 沿用最广端数值作为定焦目标（两端都填时取最广端；只有一端则取那端）
    const v = value.focalMin ?? value.focalMax;
    if (v != null) onChange({ ...value, focalMin: v, focalMax: v });
  };

  const setPrimeFocal = (raw: string) => {
    const v = raw === '' ? undefined : Number(raw);
    onChange({ ...value, focalMin: v, focalMax: v });
  };

  const toggleSector = (s: DirectionSector) => {
    const set = new Set(value.directionSectors ?? []);
    if (set.has(s)) set.delete(s);
    else set.add(s);
    onChange({ ...value, directionSectors: [...set] });
  };

  /** 标记类型（§7.16 拍板：进筛选面板，多选 OR 与 visitStatuses 同构）：不选=全部同屏、只选一个=单独显示 */
  const toggleKind = (k: SpotKind) => {
    const set = new Set(value.kinds ?? []);
    if (set.has(k)) set.delete(k);
    else set.add(k);
    onChange({ ...value, kinds: [...set] });
  };

  const toggleTag = (t: string) => {
    const set = new Set(value.tags ?? []);
    if (set.has(t)) set.delete(t);
    else set.add(t);
    onChange({ ...value, tags: [...set] });
  };

  /** 拍摄状态（2026-10 改多选）：点一次选中、再点取消，选中多个取 OR */
  const toggleVisitStatus = (st: VisitStatus) => {
    const set = new Set(value.visitStatuses ?? []);
    if (set.has(st)) set.delete(st);
    else set.add(st);
    onChange({ ...value, visitStatuses: [...set] });
  };

  return (
    <div className="viewfinder rounded-lg border border-line bg-panel/90 p-3 shadow-lg shadow-black/30 backdrop-blur">
      <span className="vf-b" />

      {sourceScope && onSourceScopeChange && (
        <div className="mb-3">
          <span className="mb-1 block text-[11px] text-fog">来源</span>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'mine', 'shared'] as SourceScope[]).map((scope) => {
              const active = sourceScope === scope;
              return (
                <button
                  key={scope}
                  type="button"
                  onClick={() => onSourceScopeChange(scope)}
                  aria-pressed={active}
                  title={
                    scope === 'mine'
                      ? '只看自己发布的机位'
                      : scope === 'shared'
                        ? '只看组内共享给自己的机位'
                        : '自己的机位 + 共享给自己的机位'
                  }
                  className={chip(active)}
                >
                  {SOURCE_SCOPE_ZH[scope]}
                  {sourceCounts ? ` · ${sourceCounts[scope]}` : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <span className="mb-1 block text-[11px] text-fog">类型</span>
        <div className="flex flex-wrap gap-1.5">
          {SPOT_KINDS.map((k) => {
            const active = (value.kinds ?? []).includes(k);
            // 区域选中态用区域色（青绿）与机位金色区分，其余态复用 chip()
            const cls = !active
              ? chip(false)
              : k === 'area'
                ? 'rounded border border-area/60 bg-area/15 px-2 py-1 text-xs text-area transition-colors'
                : chip(true);
            return (
              <button
                key={k}
                type="button"
                onClick={() => toggleKind(k)}
                title={`${
                  k === 'area'
                    ? '区域=大范围自然风光目的地（景区/徒步路线）'
                    : '机位=正式机位（精确点位，不含探索）'
                }；当前共 ${kindCounts[k]} 个；可多选，命中任一即显示`}
                className={cls}
              >
                {SPOT_KIND_ZH[k]} · {kindCounts[k]}
              </button>
            );
          })}
          {/* 探索机位（§7.17）：与机位/区域同层的第三类，多选 OR（机位=正式机位，不含探索） */}
          <button
            type="button"
            onClick={() => onChange({ ...value, explore: value.explore ? undefined : true })}
            aria-pressed={!!value.explore}
            title={`探索机位=地图探索时的待确认点位（仅机位，状态固定未去）；当前共 ${exploreCount} 个；与机位/区域同层多选，命中任一即显示（机位不含探索）`}
            className={
              value.explore
                ? 'rounded border border-explore/60 bg-explore/15 px-2 py-1 text-xs text-explore transition-colors'
                : chip(false)
            }
          >
            探索 · {exploreCount}
          </button>
        </div>
      </div>

      <div className="mt-3">
        <span className="mb-1 block text-[11px] text-fog">拍摄状态</span>
        <div className="flex flex-wrap gap-1.5">
          {VISIT_STATUSES.map((st) => {
            const active = (value.visitStatuses ?? []).includes(st);
            return (
              <button
                key={st}
                type="button"
                onClick={() => toggleVisitStatus(st)}
                title={`手动标记（不从样张推导）：当前共 ${visitCounts[st]} 个；可多选，命中任一即显示`}
                className={chip(active)}
              >
                {VISIT_STATUS_ZH[st]} · {visitCounts[st]}
              </button>
            );
          })}
        </div>
      </div>

      <label className="block mt-3">
        <span className="mb-1 block text-[11px] text-fog">关键词（名称 / 备注）</span>
        <input
          value={value.q ?? ''}
          onChange={(e) => onChange({ ...value, q: e.target.value || undefined })}
          placeholder="如：日落、天桥…"
          className="w-full rounded-md border border-line bg-white/[0.04] px-2.5 py-1.5 text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none"
        />
      </label>

      <div className="mt-3">
        <span className="mb-1 block text-[11px] text-fog">朝向</span>
        <div className="flex flex-wrap gap-1.5">
          {DIRECTION_SECTORS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => toggleSector(s)}
              className={chip((value.directionSectors ?? []).includes(s))}
            >
              {SECTOR_ZH[s]}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3">
        <span className="mb-1 block text-[11px] text-fog">{primeMode ? '焦段' : '焦段范围（mm）'}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {primeMode ? (
            <>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={2000}
                value={value.focalMin ?? ''}
                onChange={(e) => setPrimeFocal(e.target.value)}
                placeholder="焦段"
                className="w-24 rounded-md border border-line bg-white/[0.04] px-2.5 py-1.5 font-mono text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none"
              />
              <span className="text-[11px] text-fog">mm</span>
            </>
          ) : (
            <>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={2000}
                value={value.focalMin ?? ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    focalMin: e.target.value === '' ? undefined : Number(e.target.value),
                  })
                }
                placeholder="最广"
                className="w-20 rounded-md border border-line bg-white/[0.04] px-2.5 py-1.5 font-mono text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none"
              />
              <span className="text-[11px] text-fog">–</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={2000}
                value={value.focalMax ?? ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    focalMax: e.target.value === '' ? undefined : Number(e.target.value),
                  })
                }
                placeholder="最长"
                className="w-20 rounded-md border border-line bg-white/[0.04] px-2.5 py-1.5 font-mono text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none"
              />
            </>
          )}
          {/* 只放宽最长端（用户拍板：不够长可裁切，不够广拍不到）；最广端永不放宽。
              容差为自定义百分比：0/留空=不放宽，10=最长端 +10%（28–75 → 28–82.5）。 */}
          <label
            className="flex items-center gap-1 text-[11px] text-fog"
            title="只放宽最长端；0 或留空 = 不放宽（最广端永不放宽）"
          >
            最长 +
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={100}
              step={1}
              aria-label="最长端容差百分比"
              value={
                value.focalMaxTolerance != null
                  ? Math.round(value.focalMaxTolerance * 100)
                  : ''
              }
              onChange={(e) =>
                onChange({
                  ...value,
                  focalMaxTolerance:
                    e.target.value === ''
                      ? undefined
                      : Math.min(Math.max(Number(e.target.value), 0), 100) / 100,
                })
              }
              disabled={value.focalMin == null || value.focalMax == null}
              placeholder="0"
              className="w-14 rounded-md border border-line bg-white/[0.04] px-2 py-1.5 font-mono text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none disabled:opacity-40"
            />
            %
          </label>
        </div>
        {/* 定焦模式（2026-11-08 用户澄清）：勾选后目标焦段收为单值（focalMin=focalMax），
            查询范围 = 单值 + 最长端容差；不是筛掉变焦机位。 */}
        <label
          className="mt-1.5 flex items-center gap-1.5 text-[11px] text-fog"
          title="勾选后按单个焦段筛选（查询范围 = 该焦段 + 最长端容差）；不是筛选定焦机位"
        >
          <input
            type="checkbox"
            checked={primeMode}
            onChange={(e) => togglePrimeMode(e.target.checked)}
            className="accent-gold"
          />
          定焦
        </label>
        {!primeMode && (value.focalMin == null) !== (value.focalMax == null) && (
          <p className="mt-1 text-[10px] text-fog/70">两端都填才生效；单边需求用下方快捷档</p>
        )}
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {BANDS.map((b) => (
            <button
              key={b.value}
              type="button"
              onClick={() => onChange({ ...value, focalBand: value.focalBand === b.value ? undefined : b.value })}
              className={chip(value.focalBand === b.value)}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>

      {allTags.length > 0 && (
        <div className="mt-3">
          <span className="mb-1 block text-[11px] text-fog">标签</span>
          <div className="flex flex-wrap gap-1.5">
            {allTags.map((t) => (
              <button key={t} type="button" onClick={() => toggleTag(t)} className={chip((value.tags ?? []).includes(t))}>
                {t}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
