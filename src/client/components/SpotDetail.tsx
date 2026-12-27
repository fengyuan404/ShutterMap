import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { SECTOR_CENTERS, inSector } from '../../shared/filter';
import { MAX_FOV_LENGTH_M, MIN_FOV_LENGTH_M, fovLengthToSlider, horizontalFovDeg, sliderToFovLength } from '../../shared/fov';
import {
  bestLightTime,
  DIRECT_LIGHT_MAX_DIFF,
  formatHM,
  fromDateKey,
  getSunInfo,
  toDateKey,
} from '../../shared/sun';
import type { SunWindow } from '../../shared/sun';
import { DIRECTION_SECTORS, VISIT_STATUSES } from '../../shared/types';
import type { DirectionSector, VisitStatus } from '../../shared/types';
import type { PhotoDTO, SpotDTO } from '../../shared/api';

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

export const sectorOf = (dir: number): DirectionSector | null =>
  DIRECTION_SECTORS.find((s) => inSector(dir, SECTOR_CENTERS[s])) ?? null;

export const focalText = (min: number | null, max: number | null): string => {
  if (min == null && max == null) return '未记录';
  if (min != null && max != null && min !== max) return `${min}–${max} mm`;
  const v = min ?? (max as number);
  return `${v} mm 定焦`;
};

/** FOV 锥小图例：虚线弧=广角端（浅填充）、实线弧=长焦端（深填充），与地图描边一一对应 */
const FovFan = ({ dashed }: { dashed: boolean }) => (
  <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" aria-hidden>
    <path
      d="M10 13 L6 6.07 A8 8 0 0 1 14 6.07 Z"
      fill="var(--color-gold)"
      fillOpacity={dashed ? 0.35 : 0.8}
      stroke="var(--color-gold)"
      strokeWidth="1.4"
      strokeDasharray={dashed ? '2.5 2' : undefined}
      strokeLinejoin="round"
    />
  </svg>
);

/** 锥长快捷档（队列②拍板：默认 500m，不同机位有效视距不同） */
const FOV_LENGTH_PRESETS = [100, 200, 500, 1000, 2000];
const fovLengthLabel = (m: number): string => (m >= 1000 ? `${m / 1000}km` : `${m}m`);

/** 滑块拖动提交的节流间隔（优化队列⑥拍板：~150ms 节流即时 PATCH，松手/change 兜底最终值） */
const SLIDER_THROTTLE_MS = 150;

/** FOV 取景范围区块：勾选焦段 → 地图叠加全画幅水平视场扇形（§7.11）；
 *  锥长为机位属性（队列②）：数值输入（失焦/回车提交）+ 快捷档 + 拖动滑块（队列⑥，线性刻度），
 *  三者双向联动、直改即时 PATCH，固定不随地图缩放 */
function FovSection({
  options,
  checked,
  onToggle,
  fovLengthM,
  onLengthChange,
  readOnly = false,
}: {
  options: number[];
  checked: number[];
  onToggle: (focal: number) => void;
  /** 当前生效锥长（已解析默认值） */
  fovLengthM: number;
  onLengthChange: (m: number) => void;
  /** 共享机位：隐藏锥长编辑（位置/参数仅发布者可改），仍可切换本地查看的焦段 */
  readOnly?: boolean;
}) {
  const [lenInput, setLenInput] = useState(String(fovLengthM));
  const [sliderVal, setSliderVal] = useState(() => fovLengthToSlider(fovLengthM));
  /** 拖动中标记：拖动期间以本地值为准，不被节流 PATCH 往返的 refetch 拽回旧值 */
  const draggingRef = useRef(false);
  // 外部改动（快捷档 / 数值提交 / 保存往返后的 refetch）同步回滑块与输入框
  useEffect(() => {
    if (draggingRef.current) return;
    setLenInput(String(fovLengthM));
    setSliderVal(fovLengthToSlider(fovLengthM));
  }, [fovLengthM]);

  // —— 滑块拖动：本地即时反馈 + 节流 PATCH（闭包只用 ref，注册一次即可长期有效） ——
  const pendingRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastCommitRef = useRef(0);
  const onLengthChangeRef = useRef(onLengthChange);
  useEffect(() => {
    onLengthChangeRef.current = onLengthChange;
  });
  const commitNow = (m: number) => {
    lastCommitRef.current = Date.now();
    onLengthChangeRef.current(m);
  };
  const scheduleCommit = (m: number) => {
    pendingRef.current = m;
    const wait = Math.max(0, SLIDER_THROTTLE_MS - (Date.now() - lastCommitRef.current));
    if (wait === 0) {
      pendingRef.current = null;
      commitNow(m);
      return;
    }
    if (timerRef.current == null) {
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const p = pendingRef.current;
        pendingRef.current = null;
        if (p != null) commitNow(p);
      }, wait);
    }
  };
  const flushCommit = () => {
    if (timerRef.current != null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const p = pendingRef.current;
    pendingRef.current = null;
    if (p != null) commitNow(p);
  };
  // 卸载时清掉未触发的定时器
  useEffect(
    () => () => {
      if (timerRef.current != null) clearTimeout(timerRef.current);
    },
    [],
  );
  // 原生 change（鼠标松手 / 键盘提交）＝ 兜底提交最终值并退出拖动态
  const sliderRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = sliderRef.current;
    if (!el) return;
    const onNativeChange = () => {
      draggingRef.current = false;
      flushCommit();
    };
    el.addEventListener('change', onNativeChange);
    return () => el.removeEventListener('change', onNativeChange);
    // flushCommit 仅依赖 ref（见上），首帧闭包长期有效
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const handleSliderInput = (t: number) => {
    draggingRef.current = true;
    setSliderVal(t);
    const m = sliderToFovLength(t);
    setLenInput(String(m));
    scheduleCommit(m);
  };

  const commitLength = () => {
    const v = Math.round(Number(lenInput));
    if (!Number.isFinite(v) || v < MIN_FOV_LENGTH_M || v > MAX_FOV_LENGTH_M) {
      setLenInput(String(fovLengthM));
      return;
    }
    if (v !== fovLengthM) onLengthChange(v);
  };

  return (
    <div className="mt-4 rounded-md border border-gold/25 bg-gold/[0.04] p-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="font-mono text-[10px] tracking-[0.25em] text-gold">FOV · 取景范围</span>
        <span className="font-mono text-[10px] text-fog" title="视场角按全画幅（传感器宽度 36mm）水平方向推算，不含遮挡与垂直视野">
          全画幅 36mm
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((focal) => {
          const on = checked.includes(focal);
          const dashed = options.length > 1 && focal === options[0];
          return (
            <button
              key={focal}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => onToggle(focal)}
              title={`全画幅水平视场 ≈ ${Math.round(horizontalFovDeg(focal))}°`}
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                on ? 'border-gold/60 bg-gold/15 text-gold' : 'border-line text-fog hover:text-chalk'
              }`}
            >
              <FovFan dashed={dashed} />
              {focal}mm
            </button>
          );
        })}
      </div>
      {readOnly ? (
        <p className="mt-2.5 font-mono text-[11px] text-fog">锥长 {fovLengthLabel(fovLengthM)}（由发布者设置）</p>
      ) : (
        <>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span
              className="text-[11px] text-fog"
              title="锥长按机位有效视距设置（默认 500m），固定不随地图缩放变化"
            >
              锥长
            </span>
            <input
              type="number"
              inputMode="numeric"
              min={MIN_FOV_LENGTH_M}
              max={MAX_FOV_LENGTH_M}
              value={lenInput}
              onChange={(e) => setLenInput(e.target.value)}
              onBlur={commitLength}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              aria-label="FOV 锥长（米）"
              className="w-20 rounded border border-line bg-black/30 px-1.5 py-0.5 font-mono text-[11px] text-chalk focus:border-gold/60 focus:outline-none"
            />
            <span className="font-mono text-[10px] text-fog">m</span>
            {FOV_LENGTH_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onLengthChange(p)}
                className={`rounded-full border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                  fovLengthM === p
                    ? 'border-gold/60 bg-gold/15 text-gold'
                    : 'border-line text-fog hover:text-chalk'
                }`}
              >
                {fovLengthLabel(p)}
              </button>
            ))}
          </div>
          {/* 锥长滑块（队列⑥，拍板线性刻度）：拖动即时改锥长，与数值输入/快捷档三向联动 */}
          <input
            ref={sliderRef}
            type="range"
            min={0}
            max={1}
            step={0.001}
            value={sliderVal}
            onChange={(e) => handleSliderInput(Number(e.target.value))}
            aria-label="FOV 锥长滑块"
            title="拖动调整锥长（线性刻度：左端 10m、右端 10km；精细值请用数值输入或快捷档）"
            className="mt-2 w-full cursor-pointer accent-[var(--color-gold)]"
          />
        </>
      )}
    </div>
  );
}

/** 方位线小色标：与地图上日出/日落虚线同色，兼作图例 */
const SunDash = ({ color }: { color: string }) => (
  <span
    className="mr-1.5 inline-block w-4 border-t-2 border-dashed align-middle"
    style={{ borderColor: color }}
  />
);

const windowText = (morning: SunWindow | null, evening: SunWindow | null): string => {
  const parts: string[] = [];
  if (morning) parts.push(`晨 ${formatHM(morning.start)}–${formatHM(morning.end)}`);
  if (evening) parts.push(`暮 ${formatHM(evening.start)}–${formatHM(evening.end)}`);
  return parts.length > 0 ? parts.join(' · ') : '—';
};

function SunRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="shrink-0 text-fog">{label}</dt>
      <dd className="text-right font-mono text-chalk">{children}</dd>
    </div>
  );
}

/** 光线区块：选定日期的日出/日落方位、黄金/蓝调时刻与最佳光线时间（§7.10） */
function SunSection({
  spot,
  sunDate,
  onSunDateChange,
}: {
  spot: SpotDTO;
  sunDate: string;
  onSunDateChange: (key: string) => void;
}) {
  const date = useMemo(() => fromDateKey(sunDate), [sunDate]);
  const info = useMemo(() => getSunInfo(spot.lat, spot.lng, date), [spot.lat, spot.lng, date]);
  // 多方位（队列①）：逐方位算最佳光线（单元素数组 = 该方位单独对齐）
  const bests = useMemo(
    () =>
      spot.directionsDeg.map((d) => ({ d, best: bestLightTime(spot.lat, spot.lng, [d], date) })),
    [spot.lat, spot.lng, spot.directionsDeg, date],
  );
  const azText = (az: number | null): string => {
    if (az == null) return '—';
    const sector = sectorOf(az);
    return `${az}°${sector ? ` ${SECTOR_ZH[sector]}` : ''}`;
  };

  return (
    <div className="mt-4 rounded-md border border-gold/25 bg-gold/[0.04] p-3">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] tracking-[0.25em] text-gold">SUN · 光线</span>
        <input
          type="date"
          value={sunDate}
          onChange={(e) => onSunDateChange(e.target.value || toDateKey(new Date()))}
          aria-label="光线日期"
          className="rounded border border-line bg-black/30 px-1.5 py-0.5 font-mono text-[11px] text-chalk [color-scheme:dark]"
        />
      </div>
      {info.alwaysUp || info.alwaysDown ? (
        <p className="text-xs text-fog">
          {info.alwaysUp ? '极昼：今天太阳整日不落' : '极夜：今天太阳整日不升'}
        </p>
      ) : (
        <dl className="space-y-1.5 text-xs">
          <SunRow label="日出">
            <SunDash color="#f5b32b" />
            {info.sunrise ? `${formatHM(info.sunrise)} · ${azText(info.sunriseAzimuth)}` : '—'}
          </SunRow>
          <SunRow label="日落">
            <SunDash color="#b07d14" />
            {info.sunset ? `${formatHM(info.sunset)} · ${azText(info.sunsetAzimuth)}` : '—'}
          </SunRow>
          <SunRow label="黄金时刻">{windowText(info.goldenMorning, info.goldenEvening)}</SunRow>
          <SunRow label="蓝调时刻">{windowText(info.blueMorning, info.blueEvening)}</SunRow>
          {bests.map(({ d, best }) =>
            best ? (
              <SunRow key={d} label={bests.length > 1 ? `最佳·${d}°` : '最佳光线'}>
                {best.diff <= DIRECT_LIGHT_MAX_DIFF ? (
                  <span className="text-gold">{formatHM(best.time)}（偏 {best.diff.toFixed(1)}°）</span>
                ) : (
                  <span className="text-fog">无正面直射（最近偏 {Math.round(best.diff)}°）</span>
                )}
              </SunRow>
            ) : null,
          )}
        </dl>
      )}
    </div>
  );
}

interface SpotDetailProps {
  spot: SpotDTO;
  photos?: PhotoDTO[];
  uploading: boolean;
  /** FOV 可选焦段（区间两端归一化，1-2 个；空 = 焦段未记录不显示区块） */
  fovOptions: number[];
  /** FOV 当前勾选的焦段（地图上画锥的依据） */
  fovFocals: number[];
  onToggleFocal: (focal: number) => void;
  /** FOV 锥长（米，已解析为生效值；队列②机位属性，默认 500m） */
  fovLengthM: number;
  onFovLengthChange: (m: number) => void;
  /** 拍摄状态一键切换（队列③，即时 PATCH）；回收站模式只读展示 */
  onSetVisitStatus: (status: VisitStatus) => void;
  /** 区域↔机位互转（§7.16，即时 PATCH kind；转换后打开编辑表单补字段） */
  onConvertKind: (kind: 'spot' | 'area') => void;
  /** 太阳光线选定日期（'YYYY-MM-DD'），与列表最佳光线排序共享 */
  sunDate: string;
  onSunDateChange: (key: string) => void;
  onEdit: () => void;
  onDelete: () => void;
  /** 分享到组（仅所有者未删除机位） */
  onShare?: () => void;
  onRestore?: () => void;
  onPurge?: () => void;
  onClose: () => void;
  onUpload: (files: File[]) => void;
  onViewPhoto: (photo: PhotoDTO) => void;
}

/**
 * 机位详情面板：字段 + 样张网格。
 * 已删除机位（回收站）只提供恢复/彻底删除；未删除机位提供编辑/删除。
 * 按机位自身 deletedAt 分派而非"回收站模式"——回收站模式下也会点到未删除机位。
 */
export default function SpotDetail({
  spot,
  photos,
  uploading,
  fovOptions,
  fovFocals,
  onToggleFocal,
  fovLengthM,
  onFovLengthChange,
  onSetVisitStatus,
  onConvertKind,
  sunDate,
  onSunDateChange,
  onEdit,
  onDelete,
  onShare,
  onRestore,
  onPurge,
  onClose,
  onUpload,
  onViewPhoto,
}: SpotDetailProps) {
  const [confirming, setConfirming] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const deleted = spot.deletedAt != null;
  const isArea = spot.kind === 'area';
  const isOwner = spot.access === 'owner';
  const isShared = !isOwner;

  return (
    <div className="viewfinder flex h-full max-h-[inherit] flex-col overflow-hidden rounded-xl border border-line bg-panel/90 shadow-2xl shadow-black/50 backdrop-blur">
      <span className="vf-b" />
      <header className="flex items-start justify-between gap-2 border-b border-line px-4 pb-3 pt-4">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-mono text-[10px] tracking-[0.25em] text-gold">
            {isArea ? 'AREA' : 'SPOT'} · {spot.id}
            {isArea && (
              <span className="rounded border border-area/40 bg-area/10 px-1.5 py-0.5 text-[10px] tracking-normal text-area">
                区域
              </span>
            )}
            {/* 探索机位（§7.17）：紫色徽标；状态只读（服务端强制未去），转正走编辑页取消勾选 */}
            {spot.isExplore && (
              <span className="rounded border border-explore/40 bg-explore/10 px-1.5 py-0.5 text-[10px] tracking-normal text-explore">
                探索
              </span>
            )}
            {isShared && (
              <span className="rounded border border-gold/40 bg-gold/10 px-1.5 py-0.5 text-[10px] tracking-normal text-gold">
                共享
              </span>
            )}
          </p>
          <h2 className="mt-1 truncate text-lg font-medium text-chalk">
            {spot.name || (isArea ? '未命名区域' : '未命名机位')}
          </h2>
          {isShared && (
            <p className="mt-1 text-[11px] text-fog">
              来自 {spot.ownerUsername || '其他用户'} · 只读共享（可修改自己的拍摄状态）
            </p>
          )}
          {deleted && (
            <p className="mt-1 inline-block rounded border border-red-400/50 bg-red-400/10 px-1.5 py-0.5 text-[10px] text-red-300">
              已删除 · {spot.deletedAt ? new Date(spot.deletedAt).toLocaleString() : ''}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭"
          className="rounded p-1.5 text-fog transition-colors hover:bg-white/5 hover:text-chalk"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-4 text-sm">
        <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-3">
          {/* 朝向/焦段为机位语义，区域隐藏（数据保留，转回机位即恢复展示） */}
          {!isArea && (
            <>
              <dt className="text-xs text-fog">朝向</dt>
              <dd className="flex flex-wrap items-center gap-x-3 gap-y-1 text-chalk">
                {spot.directionsDeg.length > 0 ? (
                  spot.directionsDeg.map((d) => {
                    const sec = sectorOf(d);
                    return (
                      <span key={d} className="flex items-center gap-1.5">
                        <svg viewBox="0 0 24 24" className="h-4 w-4" style={{ transform: `rotate(${d}deg)` }}>
                          <path d="M12 4.5l5.6 13-5.6-3.4-5.6 3.4z" fill="var(--color-gold)" />
                        </svg>
                        <span className="font-mono">{d}°</span>
                        {sec && <span className="text-fog">{SECTOR_ZH[sec]}</span>}
                      </span>
                    );
                  })
                ) : (
                  <span className="text-fog">未记录</span>
                )}
              </dd>

              <dt className="text-xs text-fog">焦段</dt>
              <dd className="font-mono text-chalk">{focalText(spot.focalMin, spot.focalMax)}</dd>
            </>
          )}

          <dt className="text-xs text-fog">状态</dt>
          <dd className="flex flex-wrap items-center gap-1.5">
            {deleted || spot.isExplore ? (
              <span className="text-fog">
                {VISIT_STATUS_ZH[spot.visitStatus]}
                {spot.isExplore ? '（探索中，转正后可标记）' : '（只读）'}
              </span>
            ) : (
              VISIT_STATUSES.map((st) => {
                const active = spot.visitStatus === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => onSetVisitStatus(st)}
                    aria-pressed={active}
                    title="拍摄状态为手动标记，不从样张数量推导"
                    className={`rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                      active
                        ? 'border-gold/60 bg-gold/15 text-gold'
                        : 'border-line text-fog hover:text-chalk'
                    }`}
                  >
                    {VISIT_STATUS_ZH[st]}
                  </button>
                );
              })
            )}
          </dd>

          {spot.sharedGroups.length > 0 && !deleted && (
            <>
              <dt className="text-xs text-fog">{isOwner ? '已分享到' : '来源组'}</dt>
              <dd className="flex flex-wrap gap-1">
                {spot.sharedGroups.map((g) => (
                  <span
                    key={g.id}
                    className="rounded-full border border-line px-2 py-0.5 text-[11px] text-fog"
                  >
                    {g.name}
                  </span>
                ))}
              </dd>
            </>
          )}

          <dt className="text-xs text-fog">坐标</dt>
          <dd className="font-mono text-xs text-fog">
            {spot.lat.toFixed(6)}, {spot.lng.toFixed(6)}
          </dd>

          <dt className="text-xs text-fog">更新</dt>
          <dd className="text-xs text-fog">{new Date(spot.updatedAt).toLocaleString()}</dd>
        </dl>

        {/* 区域↔机位互转（§7.16）：踩点后发现精确点位即转机位（补朝向/焦段），反向同理；仅所有者 */}
        {isOwner && !deleted && (
          <button
            type="button"
            onClick={() => onConvertKind(isArea ? 'spot' : 'area')}
            title={isArea ? '转为机位：适合此地已有精确出片点位，转换后可在编辑表单补充朝向/焦段' : '转为区域：不再需要精确点位，改为大范围目的地标记'}
            className="mt-3 rounded border border-line px-2.5 py-1 text-xs text-fog transition-colors hover:border-area/50 hover:text-area"
          >
            {isArea ? '转为机位 →' : '转为区域 →'}
          </button>
        )}

        {spot.tags.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {spot.tags.map((t) => (
              <span key={t} className="rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-xs text-gold">
                {t}
              </span>
            ))}
          </div>
        )}

        {spot.notes && (
          <p className="mt-4 whitespace-pre-wrap rounded-md border border-line bg-white/[0.03] p-3 text-[13px] leading-6 text-chalk">
            {spot.notes}
          </p>
        )}

        {/* FOV 与光线均为选中态的"拍摄方案"信息，回收站已删除机位不显示 */}
        {!deleted && spot.directionsDeg.length > 0 && fovOptions.length > 0 && (
          <FovSection
            options={fovOptions}
            checked={fovFocals}
            onToggle={onToggleFocal}
            fovLengthM={fovLengthM}
            onLengthChange={onFovLengthChange}
            readOnly={isShared}
          />
        )}
        {!deleted && <SunSection spot={spot} sunDate={sunDate} onSunDateChange={onSunDateChange} />}

        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs text-fog">样张（{photos?.length ?? 0}）</span>
            {isOwner && !deleted && (
              <>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  className="rounded-md border border-line px-2.5 py-1 text-xs text-chalk transition-colors hover:border-gold/60 hover:text-gold disabled:opacity-50"
                >
                  {uploading ? '上传中…' : '+ 上传样张'}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    if (files.length > 0) onUpload(files);
                    e.target.value = '';
                  }}
                />
              </>
            )}
          </div>
          {photos && photos.length > 0 ? (
            <div className="grid grid-cols-3 gap-1.5">
              {photos.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onViewPhoto(p)}
                  className="group relative aspect-square overflow-hidden rounded-md border border-line bg-black/30"
                  title={p.caption || undefined}
                >
                  <img
                    src={p.fileThumb}
                    alt={p.caption || '样张'}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform group-hover:scale-105"
                  />
                  {p.isCover && (
                    <span className="absolute left-1 top-1 rounded bg-gold px-1 py-0.5 font-mono text-[9px] text-ink">
                      封面
                    </span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <p className="rounded-md border border-dashed border-line px-3 py-4 text-center text-xs text-fog">
              {uploading
                ? '正在处理并上传…'
                : isShared
                  ? '发布者还没有上传样张'
                  : '还没有样张，点击上方按钮添加（服务端自动压缩三档并读取拍摄参数）'}
            </p>
          )}
        </div>
      </div>

      <footer className="flex items-center gap-2 border-t border-line px-4 py-3">
        {deleted ? (
          <>
            <button
              type="button"
              onClick={onRestore}
              className="flex-1 rounded-md bg-gold px-3 py-2 text-sm font-medium text-ink"
            >
              恢复机位
            </button>
            {confirming ? (
              <>
                <button
                  type="button"
                  onClick={onPurge}
                  className="flex-1 rounded-md border border-red-400/60 bg-red-400/10 px-3 py-2 text-sm text-red-300"
                >
                  确认清空
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="rounded-md px-2 py-2 text-sm text-fog hover:text-chalk"
                >
                  取消
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="flex-1 rounded-md border border-line px-3 py-2 text-sm text-fog transition-colors hover:border-red-400/60 hover:text-red-300"
              >
                彻底删除
              </button>
            )}
          </>
        ) : isShared ? (
          <>
            <span className="flex-1 text-xs leading-5 text-fog">
              共享机位 · 只读{isShared && spot.ownerUsername ? `（来自 ${spot.ownerUsername}）` : ''}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-line px-3 py-2 text-sm text-chalk transition-colors hover:border-gold/50 hover:text-gold"
            >
              关闭
            </button>
          </>
        ) : (
          <>
            {onShare && (
              <button
                type="button"
                onClick={onShare}
                title="把机位分享到组（组员可查看压缩图并维护各自拍摄状态）"
                className="rounded-md border border-line px-3 py-2 text-sm text-chalk transition-colors hover:border-gold/60 hover:text-gold"
              >
                分享
              </button>
            )}
            <button
              type="button"
              onClick={onEdit}
              className="flex-1 rounded-md border border-line px-3 py-2 text-sm text-chalk transition-colors hover:border-gold/60 hover:text-gold"
            >
              编辑
            </button>
            {confirming ? (
              <div className="flex flex-1 gap-2">
                <button
                  type="button"
                  onClick={onDelete}
                  className="flex-1 rounded-md bg-gold px-3 py-2 text-sm font-medium text-ink"
                >
                  确认删除
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="rounded-md border border-line px-3 py-2 text-sm text-fog hover:text-chalk"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="flex-1 rounded-md px-3 py-2 text-sm text-fog transition-colors hover:text-gold"
              >
                删除
              </button>
            )}
          </>
        )}
      </footer>
    </div>
  );
}
