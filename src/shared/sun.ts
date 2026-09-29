/**
 * 太阳方位与黄金时刻纯逻辑（DEVELOPMENT.md §7.10）—— 基于 suncalc v2。
 * suncalc v2 的方位角即为罗盘制（0=北、顺时针、度），与机位朝向存储约定（0–359）同制，零换算；
 * getTimes 与传入时刻无关（按太阳日取整），这里统一以"当地时间正午"构造，语义最稳。
 */
import { addTime, getPosition, getTimes } from 'suncalc';
import { angleDiff } from './filter';

// 蓝调时刻 = 太阳高度 -4° 的横穿点（晨间到达 = 蓝调结束；傍晚跌破 = 蓝调开始）。
// 注册进 suncalc 模块级 times 表，重复注册幂等（同名结果键后写覆盖，已实测确认）。
addTime(-4, 'blueHourEnd', 'blueHourStart');

/** 视为"存在正面直射"的最大方位偏差；超过（如高纬冬季的朝北机位）在排序中沉底 */
export const DIRECT_LIGHT_MAX_DIFF = 45;

/** 黄金/蓝调时刻窗口（按太阳高度角）：黄金 -4°~+6°（PhotoPills 口径），蓝调 -6°~-4° */

export interface SunWindow {
  start: Date;
  end: Date;
}

export interface SunInfo {
  /** 日出/日落时刻；极昼/极夜为 null */
  sunrise: Date | null;
  sunset: Date | null;
  /** 日出/日落罗盘方位角（0–359 整数）；极昼/极夜为 null */
  sunriseAzimuth: number | null;
  sunsetAzimuth: number | null;
  goldenMorning: SunWindow | null;
  goldenEvening: SunWindow | null;
  blueMorning: SunWindow | null;
  blueEvening: SunWindow | null;
  /** 极昼（太阳整日不落）/极夜（整日不升） */
  alwaysUp: boolean;
  alwaysDown: boolean;
}

export interface BestLight {
  /** 日出→日落间太阳方位与机位朝向夹角最小的时刻 */
  time: Date;
  /** 最小夹角（0–180 度） */
  diff: number;
}

// v2 类型里 addTime 注册的自定义时间走索引签名（Date | boolean | null | undefined），窄化为 Date
const asDate = (v: Date | boolean | null | undefined): Date | null =>
  v instanceof Date ? v : null;

const windowOf = (start: Date | null, end: Date | null): SunWindow | null =>
  start && end && start.getTime() < end.getTime() ? { start, end } : null;

const azimuthOf = (at: Date | null, lat: number, lng: number): number | null => {
  if (!at) return null;
  const az = getPosition(at, lat, lng).azimuth;
  return Math.round(((az % 360) + 360) % 360) % 360;
};

/** 当地某天 12:00（suncalc 按太阳日取整，与时刻无关，正午构造避免日界歧义） */
const noonOf = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);

/** 日期键 'YYYY-MM-DD'（浏览器本地时区）：详情光线面板与列表最佳光线排序共享同一选定日期 */
export const toDateKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 日期键 → 当地正午 Date；非法/清空/越界输入回退今天 */
export const fromDateKey = (key: string | null | undefined): Date => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key ?? '');
  if (!m) return noonOf(new Date());
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d, 12);
  // Date 对越界分量会静默滚动（2026-13-99 → 2027-04），回程校验不匹配即视为非法
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d
    ? date
    : noonOf(new Date());
};

/** 某地某日的太阳信息（时刻窗口 + 日出日落方位角） */
export function getSunInfo(lat: number, lng: number, date: Date): SunInfo {
  const t = getTimes(noonOf(date), lat, lng);
  const blueMorningEnd = asDate(t.blueHourEnd);
  const blueEveningStart = asDate(t.blueHourStart);
  return {
    sunrise: t.sunrise,
    sunset: t.sunset,
    sunriseAzimuth: azimuthOf(t.sunrise, lat, lng),
    sunsetAzimuth: azimuthOf(t.sunset, lat, lng),
    goldenMorning: windowOf(blueMorningEnd, t.goldenHourEnd),
    goldenEvening: windowOf(t.goldenHour, blueEveningStart),
    blueMorning: windowOf(t.dawn, blueMorningEnd),
    blueEvening: windowOf(blueEveningStart, t.dusk),
    alwaysUp: t.alwaysUp === true,
    alwaysDown: t.alwaysDown === true,
  };
}

const SCAN_STEP_MS = 10 * 60_000;
const FINE_STEP_MS = 60_000;

/**
 * 机位的"最佳光线时间"：太阳方位与机位朝向对齐（夹角最小）的时刻。
 * 多方位（队列①，拍板：任一朝向对准即算）：逐时刻取「各朝向夹角的最小值」，全程最优即返回；
 * 两个朝向对齐质量接近时，扫掠天然先到（更早）的那个胜出。
 * 日出→日落先 10 分钟步进粗扫、再对最小点邻域 1 分钟细化（约百次纯计算/机位，个人量级无压力）。
 * 未记录朝向（空数组）或极昼/极夜（太阳不沿常规日弧扫掠）返回 null。
 */
export function bestLightTime(
  lat: number,
  lng: number,
  directionsDeg: readonly number[] | null | undefined,
  date: Date,
): BestLight | null {
  if (!directionsDeg || directionsDeg.length === 0) return null;
  const t = getTimes(noonOf(date), lat, lng);
  if (!t.sunrise || !t.sunset) return null;
  // 与 filter.ts 的 angleDiff 等价的环形最小夹角（多方位取各朝向最小）
  const headings = directionsDeg.map((d) => ((d % 360) + 360) % 360);
  const diffAt = (at: Date): number => {
    const az = getPosition(at, lat, lng).azimuth;
    let min = 361;
    for (const h of headings) min = Math.min(min, angleDiff(az, h));
    return min;
  };
  const scan = (from: number, to: number, step: number) => {
    let bestMs = from;
    let bestDiff = 361;
    for (let ms = from; ms <= to; ms += step) {
      const diff = diffAt(new Date(ms));
      if (diff < bestDiff) {
        bestDiff = diff;
        bestMs = ms;
      }
    }
    return { bestMs, bestDiff };
  };
  const coarse = scan(t.sunrise.getTime(), t.sunset.getTime(), SCAN_STEP_MS);
  // 细化窗口必含粗扫最优点，结果不会更差
  const fine = scan(
    Math.max(t.sunrise.getTime(), coarse.bestMs - SCAN_STEP_MS),
    Math.min(t.sunset.getTime(), coarse.bestMs + SCAN_STEP_MS),
    FINE_STEP_MS,
  );
  return { time: new Date(fine.bestMs), diff: fine.bestDiff };
}

/** 排序键：有正面直射按最佳光线时刻升序；无直射/无朝向沉底 */
export const bestLightSortKey = (best: BestLight | null | undefined): number =>
  !best || best.diff > DIRECT_LIGHT_MAX_DIFF ? Number.POSITIVE_INFINITY : best.time.getTime();

/** 按"最佳光线时间"升序（早→晚即一天的拍摄路线）；无直射/无朝向沉底且保持原相对顺序（稳定排序） */
export function sortByBestLight<T extends { id: string }>(
  spots: readonly T[],
  bestById: ReadonlyMap<string, BestLight | null>,
): T[] {
  return [...spots].sort(
    (a, b) => bestLightSortKey(bestById.get(a.id)) - bestLightSortKey(bestById.get(b.id)),
  );
}

const EARTH_RADIUS_M = 6_371_000;

/** 从 (lat, lng) 沿罗盘方位角 azimuthDeg 移动 distanceM 米的球面正解终点（地图日出/日落方位线用） */
export function destinationPoint(
  lat: number,
  lng: number,
  azimuthDeg: number,
  distanceM: number,
): [number, number] {
  const br = (azimuthDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lng1 = (lng * Math.PI) / 180;
  const sinD = Math.sin(distanceM / EARTH_RADIUS_M);
  const cosD = Math.cos(distanceM / EARTH_RADIUS_M);
  const lat2 = Math.asin(Math.sin(lat1) * cosD + Math.cos(lat1) * sinD * Math.cos(br));
  const lng2 =
    lng1 + Math.atan2(sinD * Math.sin(br) * Math.cos(lat1), cosD - Math.sin(lat1) * Math.sin(lat2));
  return [(lat2 * 180) / Math.PI, ((lng2 * 180) / Math.PI + 540) % 360 - 180];
}

/** 本地时区 HH:MM（光线面板与卡片徽标共用） */
export const formatHM = (d: Date): string =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
