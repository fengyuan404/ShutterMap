/**
 * 视场角（FOV）锥形纯逻辑（DEVELOPMENT.md §7.11）—— 从机位沿朝向画全画幅水平视场扇形。
 * 弧点坐标复用 sun.ts 的球面正解 destinationPoint，朝向任意角度可用（三角函数天然跨 0°）。
 */
import { spotFocalRange } from './filter';
import { destinationPoint } from './sun';

/** 全画幅传感器宽度（mm）；日后支持多画幅只改这里（APS-C 约 23mm） */
export const FULL_FRAME_SENSOR_WIDTH_MM = 36;

// —— FOV 锥长（队列②，用户拍板：默认 500m + 每机位字段，固定不随地图缩放）——

/** 默认锥长（米）：机位未记录 fovLengthM 时的固定取值 */
export const DEFAULT_FOV_LENGTH_M = 500;
/** 锥长下限（米）：室内/近景机位 */
export const MIN_FOV_LENGTH_M = 10;
/** 锥长上限（米）：风光超长焦极限视野 */
export const MAX_FOV_LENGTH_M = 10_000;

/**
 * 锥长归一（渲染端防御）：null/undefined/非有限值 → 默认 500m；
 * 越界值 clamp 到 [MIN, MAX]（脏数据不崩 UI；非法入库由契约 zod 拒绝）。
 */
export const resolveFovLengthM = (fovLengthM: number | null | undefined): number => {
  if (fovLengthM == null || !Number.isFinite(fovLengthM)) return DEFAULT_FOV_LENGTH_M;
  return Math.min(MAX_FOV_LENGTH_M, Math.max(MIN_FOV_LENGTH_M, fovLengthM));
};

/** 全画幅水平视场角（度）= 2·atan(36/2f)：24mm≈74°、70mm≈29°、200mm≈10° */
export const horizontalFovDeg = (focal: number): number =>
  (2 * Math.atan(FULL_FRAME_SENSOR_WIDTH_MM / (2 * focal)) * 180) / Math.PI;

// —— 锥长滑块换算（优化队列⑥，2026-10-16 用户拍板：线性刻度）——
// 滑块位置 t∈[0,1] ↔ 锥长米数（量程 = 契约 [MIN, MAX]）；低段（10–500m）行程占比小，
// 精调走数值输入/快捷档。日后若改对数刻度，只改这两个函数即可。

/** 滑块位置 → 锥长（米）：线性 round(MIN + t·(MAX−MIN))，t 越界 clamp，非有限值回退默认 */
export const sliderToFovLength = (t: number): number => {
  if (!Number.isFinite(t)) return DEFAULT_FOV_LENGTH_M;
  const clamped = Math.min(1, Math.max(0, t));
  return Math.round(MIN_FOV_LENGTH_M + clamped * (MAX_FOV_LENGTH_M - MIN_FOV_LENGTH_M));
};

/** 锥长（米）→ 滑块位置 [0,1]：null/脏值先过 resolveFovLengthM（按默认 500m 折算） */
export const fovLengthToSlider = (fovLengthM: number | null | undefined): number =>
  (resolveFovLengthM(fovLengthM) - MIN_FOV_LENGTH_M) / (MAX_FOV_LENGTH_M - MIN_FOV_LENGTH_M);

/** 机位可选的锥焦段：焦段区间归一化后的两端（去重升序，1-2 个）；未记录返回 [] */
export const fovFocalOptions = (focalMin: number | null, focalMax: number | null): number[] => {
  const range = spotFocalRange(focalMin, focalMax);
  if (!range) return [];
  const [lo, hi] = range;
  return lo === hi ? [lo] : [lo, hi];
};

const ARC_SEGMENTS = 16;

/** FOV 扇形边界点列（Polygon 用）：[圆心, 弧起点 … 16 段弧 … 弧终点]，Leaflet 自动闭合 */
export const fovConePoints = (
  lat: number,
  lng: number,
  headingDeg: number,
  fovDeg: number,
  radiusM: number,
): [number, number][] => {
  const points: [number, number][] = [[lat, lng]];
  for (let i = 0; i <= ARC_SEGMENTS; i++) {
    const bearing = headingDeg - fovDeg / 2 + (fovDeg * i) / ARC_SEGMENTS;
    points.push(destinationPoint(lat, lng, bearing, radiusM));
  }
  return points;
};
