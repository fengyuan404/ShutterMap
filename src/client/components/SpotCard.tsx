import type { SpotDTO } from '../../shared/api';
import { DIRECT_LIGHT_MAX_DIFF, formatHM } from '../../shared/sun';
import type { BestLight } from '../../shared/sun';
import { focalText } from './SpotDetail';
import { sectorOf } from './SpotDetail';

const SECTOR_ZH = { N: '北', NE: '东北', E: '东', SE: '东南', S: '南', SW: '西南', W: '西', NW: '西北' } as const;

interface SpotCardProps {
  spot: SpotDTO;
  selected: boolean;
  onClick: () => void;
  /** 回收站模式：显示勾选框 */
  checkable?: boolean;
  checked?: boolean;
  onCheck?: () => void;
  /** 最佳光线排序开启时的徽标数据（null/undefined 不显示） */
  bestLight?: BestLight | null;
}

/** 筛选结果卡片：封面缩略 + 名称 + 朝向/焦段数据窗 + 标签 */
export default function SpotCard({ spot, selected, onClick, checkable, checked, onCheck, bestLight }: SpotCardProps) {
  const isArea = spot.kind === 'area';
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left backdrop-blur-sm transition-colors ${
          selected
            ? 'border-gold/70 bg-panel ring-1 ring-gold/30'
            : 'border-line bg-panel/85 hover:border-fog/40 hover:bg-panel'
        }`}
      >
        {checkable && (
          <span
            role="checkbox"
            aria-checked={checked}
            onClick={(e) => {
              e.stopPropagation();
              onCheck?.();
            }}
            className={`grid h-4.5 w-4.5 shrink-0 place-items-center rounded border transition-colors ${
              checked ? 'border-gold bg-gold text-ink' : 'border-fog/50 text-transparent'
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
              <path d="M5 12l5 5 9-10" />
            </svg>
          </span>
        )}
        {spot.coverThumbUrl ? (
          <img
            src={spot.coverThumbUrl}
            alt=""
            loading="lazy"
            className="h-12 w-12 shrink-0 rounded-md border border-line object-cover"
          />
        ) : (
          // 区域款封面占位用山形（与机位定位图钉区分）
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-md border border-line bg-white/[0.03]">
            {isArea ? (
              <svg viewBox="0 0 24 24" className="h-5 w-5 text-area/70" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
                <path d="M3 19L9.5 8l3.5 6L16 11l5 8z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-4 w-4 text-fog/60" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M12 21s-7-6.4-7-11a7 7 0 1 1 14 0c0 4.6-7 11-7 11z" />
                <circle cx="12" cy="10" r="2.5" />
              </svg>
            )}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="block truncate text-sm text-chalk">
              {spot.name || (isArea ? '未命名区域' : '未命名机位')}
            </span>
            {isArea && (
              <span
                className="shrink-0 rounded border border-area/40 bg-area/10 px-1.5 py-0.5 text-[10px] text-area"
                title="区域：大范围自然风光目的地"
              >
                区域
              </span>
            )}
            {spot.access === 'shared' && (
              <span
                className="shrink-0 rounded border border-gold/40 bg-gold/10 px-1.5 py-0.5 text-[10px] text-gold"
                title={`共享机位，来自 ${spot.ownerUsername}；仅可修改自己的拍摄状态`}
              >
                共享
              </span>
            )}
          </span>
          {spot.access === 'shared' && (
            <span className="mt-0.5 block truncate text-[10px] text-fog">
              来自 {spot.ownerUsername || '其他用户'}
            </span>
          )}
          {/* 朝向/焦段为机位语义：区域不渲染该行（减噪） */}
          {!isArea && (
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-fog">
              {spot.directionsDeg.length > 0 ? (
                spot.directionsDeg.map((d) => {
                  const sec = sectorOf(d);
                  return (
                    <span key={d} className="flex items-center gap-1">
                      <svg viewBox="0 0 24 24" className="h-3 w-3 shrink-0" style={{ transform: `rotate(${d}deg)` }}>
                        <path d="M12 4.5l5.6 13-5.6-3.4-5.6 3.4z" fill="var(--color-gold)" />
                      </svg>
                      {d}°{sec && SECTOR_ZH[sec]}
                    </span>
                  );
                })
              ) : (
                '朝向未记录'
              )}
              · {focalText(spot.focalMin, spot.focalMax)}
            </span>
          )}
          {spot.tags.length > 0 && (
            <span className="mt-1 block truncate text-[11px] text-fog">
              {spot.tags.slice(0, 4).join(' · ')}
            </span>
          )}
        </span>
        {spot.isExplore && (
          <span
            className="shrink-0 rounded border border-explore/40 bg-explore/10 px-1.5 py-0.5 text-[10px] text-explore"
            title="探索机位：待确认点位（状态固定未去，确认后编辑取消勾选转正）"
          >
            探索
          </span>
        )}
        {spot.visitStatus === 'shot' && (
          <span
            className="shrink-0 rounded border border-gold/40 bg-gold/10 px-1.5 py-0.5 text-[10px] text-gold"
            title="已出片（手动标记）"
          >
            已出片
          </span>
        )}
        {spot.visitStatus === 'visited' && (
          <span
            className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10px] text-fog"
            title="去过未出片（手动标记）"
          >
            去过
          </span>
        )}
        {bestLight && bestLight.diff <= DIRECT_LIGHT_MAX_DIFF && (
          <span
            className="shrink-0 rounded border border-gold/40 bg-gold/10 px-1.5 py-0.5 font-mono text-[10px] text-gold"
            title="太阳方位与机位朝向对齐的时刻"
          >
            {formatHM(bestLight.time)}
          </span>
        )}
        {bestLight && bestLight.diff > DIRECT_LIGHT_MAX_DIFF && (
          <span
            className="shrink-0 rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-fog"
            title="选定日期内太阳方位无法与机位朝向对齐"
          >
            无直射
          </span>
        )}
        {spot.photoCount > 0 && (
          <span className="shrink-0 rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-fog">
            {spot.photoCount}图
          </span>
        )}
      </button>
    </li>
  );
}
