/**
 * 视场角（FOV）锥形纯逻辑（DEVELOPMENT.md §7.11）—— 从机位沿朝向画全画幅水平视场扇形。
 * 弧点坐标复用 sun.ts 的球面正解 destinationPoint，朝向任意角度可用（三角函数天然跨 0°）。
 */
import { spotFocalRange } from './filter';
import { destinationPoint } from './sun';

/** 全画幅传感器宽度（mm）；日后支持多画幅只改这里（APS-C 约 23mm） */
export const FULL_FRAME_SENSOR_WIDTH_MM = 36;

/** 全画幅水平视场角（度）= 2·atan(36/2f)：24mm≈74°、70mm≈29°、200mm≈10° */
export const horizontalFovDeg = (focal: number): number =>
  (2 * Math.atan(FULL_FRAME_SENSOR_WIDTH_MM / (2 * focal)) * 180) / Math.PI;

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
