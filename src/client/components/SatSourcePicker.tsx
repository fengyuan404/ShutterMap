import { S2CLOUDLESS_YEARS, type SatSource } from './MapView';

/**
 * 卫星档影像源子控件（§7.15，2026-10-25 用户定稿 UI）：不用独立按钮/popover，
 * 直接渲染在底图切换控件（桌面 segmented / 手机循环按钮）正下方——
 * 三源内联 segmented（Esri / 天地图影像 / 无云）+ s2 激活时的年份 chips 行。
 * 未配置天地图 Key 时「天地图影像」项隐藏（tdtAvailable=false）。
 * 样式与主 segmented 同构但小一号（从属关系可读）；实色 bg-panel。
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
  esri: 'Esri',
  tdt: '天地图影像',
  s2: '无云',
};

const SOURCE_HINT: Record<SatSource, string> = {
  esri: 'Esri 现行快照：分辨率最高（部分区域可能有云）',
  tdt: '天地图影像：国内高分辨率，与 Esri 时相不同（云区互补）',
  s2: '无云镶嵌：Sentinel-2 去云镶嵌，全图无云保证（10m 街区级）',
};

export default function SatSourcePicker({
  value,
  onChange,
  year,
  onYearChange,
  tdtAvailable,
}: SatSourcePickerProps) {
  const options: SatSource[] = tdtAvailable ? ['esri', 'tdt', 's2'] : ['esri', 's2'];

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex rounded-lg border border-line bg-panel/85 p-0.5 backdrop-blur">
        {options.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(opt)}
            aria-pressed={value === opt}
            title={SOURCE_HINT[opt]}
            className={`rounded-md px-2.5 py-1 text-[11px] transition-colors ${
              value === opt ? 'bg-gold text-ink' : 'text-fog hover:text-chalk'
            }`}
          >
            {SOURCE_LABEL[opt]}
          </button>
        ))}
      </div>

      {value === 's2' && (
        <div className="flex rounded-lg border border-line bg-panel/85 p-0.5 backdrop-blur">
          {S2CLOUDLESS_YEARS.map((y) => (
            <button
              key={y}
              type="button"
              aria-pressed={year === y}
              onClick={() => onYearChange(y)}
              title={`s2cloudless ${y} 年镶嵌版本`}
              className={`rounded-md px-1.5 py-1 font-mono text-[10px] transition-colors ${
                year === y ? 'bg-gold text-ink' : 'text-fog hover:text-chalk'
              }`}
            >
              {y}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
