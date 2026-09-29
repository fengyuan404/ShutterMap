import { useMemo, useState } from 'react';
import Modal from './Modal';
import CompassControl from './CompassControl';
import { MAX_DIRECTIONS, normalizeDirectionsDeg } from '../../shared/compass';
import { sectorOf } from './SpotDetail';
import type { SpotCreateInput, SpotDTO } from '../../shared/api';
import type { DirectionSector } from '../../shared/types';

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

/** 表单未保存内容的快照：进入"更改位置"移动模式前暂存，返回时恢复 */
export interface SpotFormDraft {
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

/** 机位表单：名称可空（展示为"未命名机位"），保证 10 秒录入（§2.1） */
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
      directionsDeg: normalizeDirectionsDeg(directions),
      focalMin: lo,
      focalMax: hi,
      tags: tags.length ? tags : undefined,
      notes: notes || undefined,
    });
  };

  return (
    <Modal
      title={spot ? '编辑机位' : '新机位'}
      eyebrow={spot ? `EDIT · ${spot.id}` : 'NEW SPOT'}
      onClose={onCancel}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="block">
          <span className="mb-1 block text-xs text-fog">名称</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            placeholder="未命名机位"
            className="w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none"
          />
        </label>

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
            {saving ? '保存中…' : '保存机位'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
