import type { SatSource } from './MapView';

/**
 * 卫星档影像源子控件（§7.15，2026-10-25 用户定稿 UI + 二次收敛）：
 * 直接渲染在底图切换控件（桌面 segmented / 手机循环按钮）正下方——
 * Esri / 天地图影像 两源内联 segmented，样式与主 segmented 同构小一号示从属。
 * 仅配置天地图 Key 后随卫星档出现（App 侧 gating）；未配置时整个源条不渲染
 * （单选项的切换条没有意义）。s2cloudless 无云镶嵌曾接入，因 10m 分辨率
 * 不满足需求已移除（详见 DEVELOPMENT.md §7.15）。
 */
interface SatSourcePickerProps {
  value: SatSource;
  onChange: (v: SatSource) => void;
}

const SOURCE_LABEL: Record<SatSource, string> = {
  esri: 'Esri',
  tdt: '天地图影像',
};

const SOURCE_HINT: Record<SatSource, string> = {
  esri: 'Esri 现行快照：分辨率最高（部分区域可能有云）',
  tdt: '天地图影像：国内高分辨率，与 Esri 时相不同（云区互补）',
};

const OPTIONS: SatSource[] = ['esri', 'tdt'];

export default function SatSourcePicker({ value, onChange }: SatSourcePickerProps) {
  return (
    <div className="flex rounded-lg border border-line bg-panel/85 p-0.5 backdrop-blur">
      {OPTIONS.map((opt) => (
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
  );
}
