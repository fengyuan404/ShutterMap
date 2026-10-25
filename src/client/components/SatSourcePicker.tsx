import { useEffect, useRef, useState } from 'react';
import { S2CLOUDLESS_YEARS, type SatSource } from './MapView';

/**
 * 卫星档影像源切换器（§7.15）：卫星底图激活时出现在顶部工具栏的 popover。
 * 三源单选（Esri 现行 / 天地图影像 / 无云镶嵌 S2）+ S2 年份 chips（2018–2023）。
 * 未配置天地图 Key 时「天地图影像」项隐藏（tdtAvailable=false）。
 * 面板悬于地图上：实色 bg-panel（悬浮元素不用低透明度背景的教训，AGENTS.md V2-2）。
 */
interface SatSourcePickerProps {
  value: SatSource;
  onChange: (v: SatSource) => void;
  /** s2cloudless 年份（仅 s2 源生效） */
  year: number;
  onYearChange: (year: number) => void;
  /** 服务端是否配置了天地图 Key（未配置时隐藏天地图影像项） */
  tdtAvailable: boolean;
}

const SOURCE_LABEL: Record<SatSource, string> = {
  esri: 'Esri 现行',
  tdt: '天地图影像',
  s2: '无云镶嵌',
};

const SOURCE_HINT: Record<SatSource, string> = {
  esri: '分辨率最高，现行快照（部分区域可能有云）',
  tdt: '国内高分辨率，与 Esri 时相不同（云区互补）',
  s2: 'Sentinel-2 去云镶嵌，全图无云保证（10m 街区级）',
};

export default function SatSourcePicker({
  value,
  onChange,
  year,
  onYearChange,
  tdtAvailable,
}: SatSourcePickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // 点击外部 / Esc 关闭面板（地图上方的轻量 popover，不占 Modal 层级）
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const options: SatSource[] = tdtAvailable ? ['esri', 'tdt', 's2'] : ['esri', 's2'];

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="切换卫星影像源"
        title="切换卫星影像源（Esri 现行 / 天地图影像 / 无云镶嵌 S2）"
        className="flex items-center gap-1.5 rounded-lg border border-line bg-panel/85 px-3 py-2 text-xs text-fog backdrop-blur transition-colors hover:text-chalk"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-3.5 w-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z" />
          <circle cx="12" cy="10" r="3" />
        </svg>
        影像 · {SOURCE_LABEL[value]}
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d={open ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+6px)] z-[1100] w-64 rounded-lg border border-line bg-panel p-2 shadow-xl"
        >
          <p className="px-2 pb-1.5 pt-1 text-[10px] uppercase tracking-widest text-fog/70">卫星影像源</p>
          {options.map((opt) => (
            <button
              key={opt}
              type="button"
              role="menuitemradio"
              aria-checked={value === opt}
              onClick={() => onChange(opt)}
              className={`flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-xs transition-colors ${
                value === opt ? 'bg-gold/15 text-gold' : 'text-fog hover:bg-white/5 hover:text-chalk'
              }`}
            >
              <span
                className={`mt-0.5 grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border ${
                  value === opt ? 'border-gold' : 'border-fog/50'
                }`}
              >
                {value === opt && <span className="h-1.5 w-1.5 rounded-full bg-gold" />}
              </span>
              <span>
                <span className="block font-medium">{SOURCE_LABEL[opt]}</span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-fog/80">{SOURCE_HINT[opt]}</span>
              </span>
            </button>
          ))}

          {value === 's2' && (
            <div className="mt-1 border-t border-line px-2 pb-1 pt-2">
              <p className="pb-1.5 text-[10px] leading-relaxed text-fog/80">年份（镶嵌版本，切换对比地物变化）</p>
              <div className="flex flex-wrap gap-1">
                {S2CLOUDLESS_YEARS.map((y) => (
                  <button
                    key={y}
                    type="button"
                    aria-pressed={year === y}
                    onClick={() => onYearChange(y)}
                    className={`rounded-md border px-2 py-1 font-mono text-[10px] transition-colors ${
                      year === y
                        ? 'border-gold/60 bg-gold/15 text-gold'
                        : 'border-line text-fog hover:text-chalk'
                    }`}
                  >
                    {y}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
