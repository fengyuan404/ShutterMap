/**
 * 筛选匹配纯逻辑（DEVELOPMENT.md §7.2 / §7.3）—— 前端过滤与后端保留能力共用，Vitest 覆盖。
 */
import { DIRECTION_SECTORS } from './types';
import type { DirectionSector, FilterQuery, Spot } from './types';

export const SECTOR_CENTERS: Record<DirectionSector, number> = {
  N: 0,
  NE: 45,
  E: 90,
  SE: 135,
  S: 180,
  SW: 225,
  W: 270,
  NW: 315,
};

/** 两角度的最小夹角（0-180） */
export const angleDiff = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** dir 是否落在以 center 为中心的 45° 扇区内（±22.5°，环形） */
export const inSector = (dir: number, center: number): boolean => angleDiff(dir, center) <= 22.5;

const FOCAL_BANDS: Record<NonNullable<FilterQuery['focalBand']>, [number | null, number | null]> = {
  wide: [null, 35],
  standard: [24, 70],
  tele: [70, null],
  supertele: [200, null],
};

/**
 * 查询焦段范围（§7.3）：目标 [最广, 最长]，**只把最长端向上放宽** `×(1+maxTol)`；
 * 最广端不放宽（不够广拍不到）。两端录入反向自动交换；容差非法/越界降级为不放大。
 */
export const focalQueryRange = (
  focalMin: number,
  focalMax: number,
  maxTolerance = 0,
): [number, number] => {
  const lo = Math.min(focalMin, focalMax);
  const hi = Math.max(focalMin, focalMax);
  const t =
    Number.isFinite(maxTolerance) && maxTolerance > 0 ? Math.min(maxTolerance, 1) : 0;
  return [lo, hi * (1 + t)];
};

/**
 * 机位焦段区间；缺 max 视为定焦（=min），缺 min 视为（=max），两者皆缺返回 null（未记录焦段）。
 */
export const spotFocalRange = (
  focalMin: number | null,
  focalMax: number | null,
): [number, number] | null => {
  if (focalMin == null && focalMax == null) return null;
  const lo = focalMin ?? (focalMax as number);
  const hi = focalMax ?? (focalMin as number);
  return [Math.min(lo, hi), Math.max(lo, hi)];
};

/** 区间交集判断；null 表示无界（广角/超长焦档） */
export const rangesOverlap = (
  a: [number, number] | null,
  bLo: number | null,
  bHi: number | null,
): boolean => {
  if (!a) return false;
  return a[0] <= (bHi ?? Infinity) && (bLo ?? 0) <= a[1];
};

export type FilterableSpot = Pick<
  Spot,
  | 'name'
  | 'notes'
  | 'tags'
  | 'kind'
  | 'isExplore'
  | 'directionsDeg'
  | 'focalMin'
  | 'focalMax'
  | 'visitStatus'
>;

/** 机位是否命中筛选条件；未设置的条件全部忽略，命中的条件之间 AND */
export function spotMatchesQuery(spot: FilterableSpot, query: FilterQuery): boolean {
  if (query.kinds?.length || query.explore) {
    // 标记类型（§7.16/§7.17）：机位 / 探索 / 区域为**同层三类、多选 OR**（命中任一即显示）。
    // 「机位」= 正式机位（不含探索）——探索机位单独成类，否则计数重叠且
    // 「机位 + 探索」会因 AND 变成只显示探索（2026-11-08 用户反馈修正）。
    const cats = new Set<string>(query.kinds ?? []);
    if (query.explore) cats.add('explore');
    const hit =
      (cats.has('explore') && spot.kind === 'spot' && spot.isExplore) ||
      (cats.has('spot') && spot.kind === 'spot' && !spot.isExplore) ||
      (cats.has('area') && spot.kind === 'area');
    if (!hit) return false;
  }
  if (query.q) {
    const kw = query.q.trim().toLowerCase();
    if (kw && !spot.name.toLowerCase().includes(kw) && !spot.notes.toLowerCase().includes(kw)) {
      return false;
    }
  }
  if (query.directionSectors?.length) {
    // 多方位（队列①）：机位任一朝向命中任一所选扇区即算命中；空数组=未记录不命中
    const hit = spot.directionsDeg.some((dir) =>
      query.directionSectors!.some((s) => inSector(dir, SECTOR_CENTERS[s])),
    );
    if (!hit) return false;
  }
  if (query.focalMin != null && query.focalMax != null) {
    // 焦段范围（§7.3）：只放宽最长端；最广端硬性保留。两端都填才生效（单边需求用 focalBand）。
    const [lo, hi] = focalQueryRange(
      query.focalMin,
      query.focalMax,
      query.focalMaxTolerance ?? 0,
    );
    if (!rangesOverlap(spotFocalRange(spot.focalMin, spot.focalMax), lo, hi)) return false;
  }
  if (query.primeOnly) {
    // 仅定焦（2026-11-08）：机位焦段归一化后上下限相等（与表单「定焦」= min=max 一致；
    // 只录一端时 spotFocalRange 也视为单值）。未记录焦段不命中。
    const r = spotFocalRange(spot.focalMin, spot.focalMax);
    if (!r || r[0] !== r[1]) return false;
  }
  if (query.focalBand) {
    const [lo, hi] = FOCAL_BANDS[query.focalBand];
    if (!rangesOverlap(spotFocalRange(spot.focalMin, spot.focalMax), lo, hi)) return false;
  }
  if (query.visitStatuses?.length) {
    // 拍摄状态（队列③，2026-10 由单选改多选）：命中任一选中状态即可（OR）；空数组不筛
    if (!query.visitStatuses.includes(spot.visitStatus)) return false;
  }
  if (query.tags?.length) {
    const own = new Set(spot.tags);
    if (!query.tags.every((t) => own.has(t))) return false;
  }
  return true;
}

/** 机位是否落在 bbox [minLng, minLat, maxLng, maxLat] 内 */
export function inBbox(
  lat: number,
  lng: number,
  bbox: [number, number, number, number],
): boolean {
  const [minLng, minLat, maxLng, maxLat] = bbox;
  return lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng;
}

export const ALL_SECTORS = DIRECTION_SECTORS;
