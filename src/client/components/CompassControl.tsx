import { useRef, useState } from 'react';
import { compassAngleFromVector } from '../../shared/compass';
import { SECTOR_CENTERS, inSector } from '../../shared/filter';
import { DIRECTION_SECTORS } from '../../shared/types';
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

interface CompassControlProps {
  value: number | null;
  /** 其余已录方位（多朝向扇形显示为弱化箭头，主箭头 = value）；单方位场景可省略 */
  arrows?: number[];
  onChange: (v: number | null) => void;
}

/** 罗盘朝向控件：可拖拽拨盘 + 八方位快捷 + 度数数据窗（§7.2）；多方位时主箭头外画弱化扇形（队列①） */
export default function CompassControl({ value, arrows, onChange }: CompassControlProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState(false);

  const angleFromEvent = (e: React.PointerEvent): number => {
    const rect = svgRef.current!.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    return compassAngleFromVector(dx, dy);
  };

  const ticks = [];
  for (let deg = 0; deg < 360; deg += 15) {
    const major = deg % 90 === 0;
    const len = major ? 8 : 4;
    const a = ((deg - 90) * Math.PI) / 180; // SVG 坐标：0° 朝上
    const r1 = 56 - len;
    ticks.push(
      <line
        key={deg}
        x1={64 + r1 * Math.cos(a)}
        y1={64 + r1 * Math.sin(a)}
        x2={64 + 56 * Math.cos(a)}
        y2={64 + 56 * Math.sin(a)}
        stroke={major ? 'var(--color-fog)' : 'rgba(255,255,255,0.18)'}
        strokeWidth={major ? 2 : 1}
      />,
    );
  }

  return (
    <div className="flex items-center gap-4">
      <svg
        ref={svgRef}
        viewBox="0 0 128 128"
        className="h-32 w-32 shrink-0 touch-none select-none"
        role="slider"
        aria-label="朝向角度"
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={value ?? undefined}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          onChange(angleFromEvent(e));
        }}
        onPointerMove={(e) => {
          if (dragging) onChange(angleFromEvent(e));
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
      >
        <circle cx="64" cy="64" r="60" fill="rgba(255,255,255,0.03)" stroke="var(--color-line)" />
        {ticks}
        {(['N', 'E', 'S', 'W'] as const).map((d, i) => {
          const pos = [
            { x: 64, y: 18 },
            { x: 110, y: 64 },
            { x: 64, y: 110 },
            { x: 18, y: 64 },
          ][i];
          return (
            <text
              key={d}
              x={pos.x}
              y={pos.y}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize="10"
              fill={d === 'N' ? 'var(--color-gold)' : 'var(--color-fog)'}
              fontFamily="var(--font-mono)"
            >
              {d}
            </text>
          );
        })}
        {(arrows ?? [])
          .filter((a) => a !== value)
          .map((a) => (
            <g key={a} transform={`rotate(${a} 64 64)`} opacity={0.35}>
              <path d="M64 26 L69.5 72 L64 66.5 L58.5 72 Z" fill="var(--color-gold)" />
            </g>
          ))}
        {value != null && (
          <g transform={`rotate(${value} 64 64)`} className="drop-shadow">
            <path d="M64 22 L70 74 L64 68 L58 74 Z" fill="var(--color-gold)" />
            <circle cx="64" cy="64" r="4" fill="var(--color-gold)" />
          </g>
        )}
      </svg>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="font-mono text-2xl text-chalk">{value != null ? `${value}°` : '--'}</p>
        <div className="flex flex-wrap gap-1.5">
          {DIRECTION_SECTORS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChange(SECTOR_CENTERS[s])}
              title={`${SECTOR_ZH[s]}（${SECTOR_CENTERS[s]}°）`}
              className={`rounded border px-2 py-1 text-xs transition-colors ${
                value != null && inSector(value, SECTOR_CENTERS[s])
                  ? 'border-gold/60 bg-gold/15 text-gold'
                  : 'border-line text-fog hover:border-fog/40 hover:text-chalk'
              }`}
            >
              {SECTOR_ZH[s]}
            </button>
          ))}
          {value != null && (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="rounded border border-line px-2 py-1 text-xs text-fog transition-colors hover:border-gold/50 hover:text-gold"
            >
              清除
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
