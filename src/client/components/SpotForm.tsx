import { useEffect, useMemo, useRef, useState } from 'react';
import Modal from './Modal';
import CompassControl from './CompassControl';
import { api } from '../lib/api';
import { MAX_DIRECTIONS, normalizeDirectionsDeg } from '../../shared/compass';
import { sectorOf } from './SpotDetail';
import type { SpotCreateInput, SpotDTO } from '../../shared/api';
import type { DirectionSector, SpotKind } from '../../shared/types';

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

const SPOT_KIND_ZH: Record<SpotKind, string> = {
  spot: '机位',
  area: '区域',
};

/** 表单未保存内容的快照：进入"更改位置"移动模式前暂存，返回时恢复 */
export interface SpotFormDraft {
  kind: SpotKind;
  isExplore: boolean;
  name: string;
  directionsDeg: number[];
  focalMin: string;
  focalMax: string;
  isFixed: boolean;
  tags: string[];
  notes: string;
}

interface SpotFormProps {
  /** 建点坐标或编辑目标当前坐标 */
  target: { lat: number; lng: number };
  /** 编辑时传入 */
  spot?: SpotDTO;
  /** 更改位置往返时恢复的表单草稿 */
  draft?: SpotFormDraft | null;
  /** 已有标签，做输入建议 */
  suggestions: string[];
  /** 最新样张的 EXIF 焦段（编辑且机位未填焦段时可一键填入） */
  focalSuggestion?: number | null;
  saving: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: (input: SpotCreateInput) => void;
  /** 编辑模式提供：点击进入地图移动模式，携带当前表单草稿 */
  onRelocate?: (draft: SpotFormDraft) => void;
}

/**
 * 机位/区域表单（§7.16）：顶部类型二选一，区域隐藏朝向/焦段（纯减法，数据保留）；
 * 名称可空（展示为"未命名机位/区域"），保证 10 秒录入（§2.1）
 */
export default function SpotForm({
  target,
  spot,
  draft,
  suggestions,
  focalSuggestion,
  saving,
  error,
  onCancel,
  onSubmit,
  onRelocate,
}: SpotFormProps) {
  // 标记类型（§7.16）：新建缺省机位；编辑可互转（朝向/焦段数据保留仅不再展示）
  const [kind, setKind] = useState<SpotKind>(draft?.kind ?? spot?.kind ?? 'spot');
  const isArea = kind === 'area';
  // 探索机位（§7.17，仅机位可勾）：勾选后拍摄状态固定未去，转正时服务端自动补「探索转入」标签
  const [isExplore, setIsExplore] = useState(
    draft?.isExplore ?? spot?.isExplore ?? false,
  );
  /** 已有访问/出片状态时勾选探索需二次确认（保存会重置为未去） */
  const [confirmExplore, setConfirmExplore] = useState(false);
  const exploreStatusConflict = spot != null && spot.visitStatus !== 'unvisited';
  const toggleExplore = (checked: boolean) => {
    if (checked && exploreStatusConflict) {
      setConfirmExplore(true);
      return;
    }
    setIsExplore(checked);
    setConfirmExplore(false);
  };
  const [name, setName] = useState(draft?.name ?? spot?.name ?? '');
  // 多方位（队列①）：拨盘编辑当前选中方位，chips 增删；最多 MAX_DIRECTIONS 个
  const [directions, setDirections] = useState<number[]>(
    draft?.directionsDeg ?? spot?.directionsDeg ?? [],
  );
  const [selIdx, setSelIdx] = useState(0);
  const [focalMin, setFocalMin] = useState(
    draft?.focalMin ?? (spot?.focalMin != null ? String(spot.focalMin) : ''),
  );
  const [focalMax, setFocalMax] = useState(
    draft?.focalMax ?? (spot?.focalMax != null ? String(spot.focalMax) : ''),
  );
  const [isFixed, setIsFixed] = useState(
    draft?.isFixed ?? (spot?.focalMin != null && spot?.focalMax === spot.focalMin),
  );
  const [tags, setTags] = useState<string[]>(draft?.tags ?? spot?.tags ?? []);
  const [tagInput, setTagInput] = useState('');
  const [notes, setNotes] = useState(draft?.notes ?? spot?.notes ?? '');

  const suggestList = useMemo(
    () => suggestions.filter((t) => !tags.includes(t)).slice(0, 8),
    [suggestions, tags],
  );

  // 区域名称预填（§7.16）：新建区域时用反查地名填默认名（景区/山名直接可读）；
  // 仅在用户尚未输入时回填（name 仍为空才写），失败静默——点选建点本就有坐标，预填是增益不是依赖
  const prefillTriedRef = useRef('');
  useEffect(() => {
    if (!isArea || spot) return;
    const key = `${target.lat},${target.lng}`;
    if (prefillTriedRef.current === key) return;
    prefillTriedRef.current = key;
    let cancelled = false;
    api
      .reverseGeocode(target.lat, target.lng)
      .then((r) => {
        if (!cancelled && r.name && name === '') setName(r.name.slice(0, 120));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // name 故意不入依赖：预填只在拿到结果时判断一次当前值
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isArea, spot, target.lat, target.lng]);

  const sel = Math.min(selIdx, Math.max(directions.length - 1, 0));
  const activeDirection = directions.length > 0 ? directions[sel] : null;

  /** 拨盘/八方位快捷：编辑选中方位；清除 = 移除选中方位（唯一时清空） */
  const setDirection = (v: number | null) => {
    if (v == null) {
      setDirections(directions.filter((_, i) => i !== sel));
      setSelIdx(Math.max(sel - 1, 0));
    } else if (directions.length === 0) {
      setDirections([v]);
      setSelIdx(0);
    } else {
      setDirections(directions.map((d, i) => (i === sel ? v : d)));
    }
  };

  /** 复制当前方位为新条目再拨开（扇形扩展）；上限 MAX_DIRECTIONS */
  const addDirection = () => {
    if (directions.length >= MAX_DIRECTIONS) return;
    setDirections([...directions, activeDirection ?? 0]);
    setSelIdx(directions.length);
  };

  const removeDirection = (idx: number) => {
    setDirections(directions.filter((_, i) => i !== idx));
    setSelIdx(Math.max(Math.min(selIdx, directions.length - 2), 0));
  };

  const addTag = (raw: string) => {
    const t = raw.trim().replace(/,+$/, '');
    if (t && !tags.includes(t) && tags.length < 20) setTags([...tags, t]);
    setTagInput('');
  };

  const submit = () => {
    const min = focalMin === '' ? null : Math.max(1, Math.round(Number(focalMin)));
    const max = isFixed ? min : focalMax === '' ? null : Math.max(1, Math.round(Number(focalMax)));
    const lo = min != null && max != null ? Math.min(min, max) : min;
    const hi = min != null && max != null ? Math.max(min, max) : max;
    onSubmit({
      name: name.trim().slice(0, 120),
      lat: target.lat,
      lng: target.lng,
      kind,
      isExplore: isArea ? false : isExplore,
      directionsDeg: isArea ? [] : normalizeDirectionsDeg(directions),
      focalMin: isArea ? null : lo,
      focalMax: isArea ? null : hi,
      tags: tags.length ? tags : undefined,
      notes: notes || undefined,
    });
  };

  return (
    <Modal
      title={spot ? (isArea ? '编辑区域' : '编辑机位') : isArea ? '新区域' : '新机位'}
      eyebrow={spot ? `EDIT · ${spot.id}` : isArea ? 'NEW AREA' : 'NEW SPOT'}
      onClose={onCancel}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {/* 标记类型（§7.16）：二选一；区域=大范围自然风光目的地（景区/徒步路线），机位=精确点位 */}
        <div>
          <span className="mb-1 block text-xs text-fog">类型</span>
          <div className="flex gap-1.5">
            {(['spot', 'area'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                aria-pressed={kind === k}
                title={
                  k === 'area'
                    ? '区域：大范围自然风光目的地（景区/徒步路线/起点），无需精确点位'
                    : '机位：精确点位（城市机位，精确到楼）'
                }
                className={`flex-1 rounded-md border px-3 py-2 text-sm transition-colors ${
                  kind === k
                    ? k === 'area'
                      ? 'border-area/60 bg-area/15 text-area'
                      : 'border-gold/60 bg-gold/15 text-gold'
                    : 'border-line text-fog hover:text-chalk'
                }`}
              >
                {SPOT_KIND_ZH[k]}
              </button>
            ))}
          </div>
        </div>

        {/* 探索机位（§7.17，仅机位可勾）：地图探索时的待确认点位；取消勾选 = 转为正式机位 */}
        {!isArea && (
          <div>
            <label className="flex cursor-pointer items-start gap-2 rounded-md border border-line bg-white/[0.02] px-3 py-2 transition-colors hover:border-explore/40">
              <input
                type="checkbox"
                checked={isExplore}
                onChange={(e) => toggleExplore(e.target.checked)}
                className="mt-0.5 accent-[#a78bfa]"
              />
              <span className="text-xs leading-5 text-fog">
                <span className="text-chalk">探索机位</span>
                <span className="block">
                  地图上看到、还没确认有没有东西可拍的点位；确认后取消勾选转为正式机位（拍摄状态固定为未去）
                </span>
              </span>
            </label>
            {confirmExplore && (
              <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-explore/40 bg-explore/10 px-3 py-2 text-xs leading-5 text-chalk">
                <span>转为探索会把拍摄状态重置为「未去」</span>
                <button
                  type="button"
                  onClick={() => {
                    setIsExplore(true);
                    setConfirmExplore(false);
                  }}
                  className="shrink-0 rounded border border-explore/50 bg-explore/15 px-2 py-0.5 text-explore transition-colors hover:border-explore"
                >
                  确认转为探索
                </button>
              </div>
            )}
          </div>
        )}

        <label className="block">
          <span className="mb-1 block text-xs text-fog">名称</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            placeholder={isArea ? '未命名区域（会尝试按位置自动填入地名）' : '未命名机位'}
            className="w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none"
          />
        </label>

        {/* 朝向/焦段为机位语义（区域是纯减法，数据保留只是不再展示，转回机位数据还在） */}
        {!isArea && (
        <div className="rounded-md border border-line bg-white/[0.02] p-3">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-xs text-fog">朝向（镜头指向，正北为 0°，可记多个）</span>
            {directions.length > 0 && directions.length < MAX_DIRECTIONS && (
              <button
                type="button"
                onClick={addDirection}
                title="复制当前朝向为新条目，再拨盘转开形成扇形"
                className="shrink-0 rounded border border-gold/40 bg-gold/10 px-2 py-0.5 text-xs text-gold transition-colors hover:border-gold"
              >
                ＋ 加一个朝向
              </button>
            )}
          </div>
          <CompassControl value={activeDirection} arrows={directions} onChange={setDirection} />
          {directions.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {directions.map((d, i) => {
                const sec = sectorOf(d);
                return (
                  <span
                    key={`${d}-${i}`}
                    className={`flex items-center overflow-hidden rounded-full border font-mono text-[11px] transition-colors ${
                      i === sel
                        ? 'border-gold/60 bg-gold/15 text-gold'
                        : 'border-line text-fog hover:border-fog/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelIdx(i)}
                      title="选中后用拨盘调整"
                      className="py-0.5 pl-2.5 pr-1"
                    >
                      {d}°{sec ? ` ${SECTOR_ZH[sec]}` : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeDirection(i)}
                      aria-label={`移除朝向 ${d}°`}
                      className="py-0.5 pl-0.5 pr-2 text-fog transition-colors hover:text-red-300"
                    >
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>
        )}

        {!isArea && (
        <div>
          <span className="mb-1 block text-xs text-fog">焦段（mm，可留空）</span>
          {spot && spot.focalMin == null && focalSuggestion != null && focalMin === '' && (
            <button
              type="button"
              onClick={() => {
                setIsFixed(true);
                setFocalMin(String(focalSuggestion));
                setFocalMax(String(focalSuggestion));
              }}
              className="mb-1.5 rounded border border-gold/40 bg-gold/10 px-2 py-0.5 text-xs text-gold"
            >
              用样张焦段填入 {focalSuggestion}mm
            </button>
          )}
          <div className="flex items-center gap-2">
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={2000}
              value={focalMin}
              onChange={(e) => {
                setFocalMin(e.target.value);
                if (isFixed) setFocalMax(e.target.value);
              }}
              placeholder="广角端"
              className="w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 font-mono text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none"
            />
            <span className="font-mono text-fog">–</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={2000}
              value={focalMax}
              disabled={isFixed}
              onChange={(e) => setFocalMax(e.target.value)}
              placeholder="长焦端"
              className="w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 font-mono text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none disabled:opacity-40"
            />
            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-fog">
              <input
                type="checkbox"
                checked={isFixed}
                onChange={(e) => {
                  setIsFixed(e.target.checked);
                  if (e.target.checked) setFocalMax(focalMin);
                }}
                className="accent-gold"
              />
              定焦
            </label>
          </div>
        </div>
        )}

        <div>
          <span className="mb-1 block text-xs text-fog">标签（回车添加）</span>
          {tags.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTags(tags.filter((x) => x !== t))}
                  className="rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-xs text-gold hover:border-gold"
                  title="点击移除"
                >
                  {t} ×
                </button>
              ))}
            </div>
          )}
          <input
            value={tagInput}
            list="tag-suggestions"
            onChange={(e) => {
              const v = e.target.value;
              if (v.includes(',')) v.split(',').forEach(addTag);
              else setTagInput(v);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addTag(tagInput);
              } else if (e.key === 'Backspace' && tagInput === '' && tags.length > 0) {
                setTags(tags.slice(0, -1));
              }
            }}
            placeholder={suggestList.length > 0 ? `如：${suggestList.slice(0, 3).join('、')}` : '城市 / 日落 / 星空…'}
            className="w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none"
          />
          <datalist id="tag-suggestions">
            {suggestions.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs text-fog">备注</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={5000}
            rows={3}
            placeholder="机位贴士：占位、时机、注意事项…"
            className="w-full resize-y rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm leading-6 text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none"
          />
        </label>

        <div className="flex items-center justify-between gap-3">
          <p className="font-mono text-[10px] text-fog">
            {target.lat.toFixed(6)}, {target.lng.toFixed(6)} · WGS-84
          </p>
          {spot && onRelocate && (
            <button
              type="button"
              onClick={() =>
                onRelocate({
                  kind,
                  isExplore: isArea ? false : isExplore,
                  name,
                  directionsDeg: normalizeDirectionsDeg(directions),
                  focalMin,
                  focalMax,
                  isFixed,
                  tags,
                  notes,
                })
              }
              className="shrink-0 rounded border border-gold/40 bg-gold/10 px-2 py-0.5 text-xs text-gold transition-colors hover:border-gold"
            >
              更改位置
            </button>
          )}
        </div>

        {error && (
          <p className="rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs leading-5 text-gold">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md px-4 py-2 text-sm text-fog transition-colors hover:text-chalk"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-gold px-4 py-2 text-sm font-medium text-ink transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {saving ? '保存中…' : isArea ? '保存区域' : '保存机位'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
