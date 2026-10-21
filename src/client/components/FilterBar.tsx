import { DIRECTION_SECTORS, VISIT_STATUSES } from '../../shared/types';
import type { DirectionSector, FilterQuery, VisitStatus } from '../../shared/types';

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

const BANDS: Array<{ value: NonNullable<FilterQuery['focalBand']>; label: string }> = [
  { value: 'wide', label: '广角 ≤35' },
  { value: 'standard', label: '标准 24–70' },
  { value: 'tele', label: '长焦 ≥70' },
  { value: 'supertele', label: '超长焦 ≥200' },
];

const TOLERANCES = [0.1, 0.2, 0.3];

interface FilterBarProps {
  value: FilterQuery;
  allTags: string[];
  /** 拍摄状态计数（队列③拍板：统计行只在筛选模式下显示——随本面板呈现；按当前列表数据源统计） */
  visitCounts: Record<VisitStatus, number>;
  onChange: (next: FilterQuery) => void;
}

const chip = (active: boolean) =>
  `rounded border px-2 py-1 text-xs transition-colors ${
    active
      ? 'border-gold/60 bg-gold/15 text-gold'
      : 'border-line text-fog hover:border-fog/40 hover:text-chalk'
  }`;

/** 检索筛选面板（§2.1）：拍摄状态统计/单选（队列③）+ 朝向扇区 / 焦段容差 / 快捷档 / 标签 / 关键词，条件间 AND */
export default function FilterBar({ value, allTags, visitCounts, onChange }: FilterBarProps) {
  const toggleSector = (s: DirectionSector) => {
    const set = new Set(value.directionSectors ?? []);
    if (set.has(s)) set.delete(s);
    else set.add(s);
    onChange({ ...value, directionSectors: [...set] });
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

      <div>
        <span className="mb-1 block text-[11px] text-fog">拍摄状态（统计 · 点击筛选，可多选）</span>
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
        <span className="mb-1 block text-[11px] text-fog">朝向（可多选）</span>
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
        <span className="mb-1 block text-[11px] text-fog">焦段</span>
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={2000}
            value={value.focal ?? ''}
            onChange={(e) =>
              onChange({ ...value, focal: e.target.value === '' ? undefined : Number(e.target.value) })
            }
            placeholder="目标焦段"
            className="w-24 rounded-md border border-line bg-white/[0.04] px-2.5 py-1.5 font-mono text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none"
          />
          <span className="text-[11px] text-fog">±</span>
          {TOLERANCES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => onChange({ ...value, focalTolerance: value.focalTolerance === t ? undefined : t })}
              disabled={value.focal == null}
              className={chip(value.focalTolerance === t)}
            >
              {Math.round(t * 100)}%
            </button>
          ))}
        </div>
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
          <span className="mb-1 block text-[11px] text-fog">标签（AND）</span>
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
