/**
 * 球面几何纯逻辑（优化队列⑦ 参考线延伸线）：两点距离、初始航向、点向射线的投影。
 * 与 sun.ts 的 destinationPoint 同一球面模型（地球平均半径、大圆路径），互为逆运算。
 */

const EARTH_RADIUS_M = 6_371_000;

const toRad = (deg: number): number => (deg * Math.PI) / 180;
const toDeg = (rad: number): number => (rad * 180) / Math.PI;

/** 两点间球面距离（米，haversine，大圆路径） */
export const haversineDistanceM = (
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number => {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
};

/** 从 (lat1,lng1) 出发指向 (lat2,lng2) 的初始航向（罗盘度，0=北、顺时针、[0,360)） */
export const initialBearingDeg = (
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number => {
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLng = toRad(lng2 - lng1);
  const y = Math.sin(dLng) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
};

/**
 * 点向射线的投影：返回 point 在「origin 沿 bearingDeg 的射线」上的沿轨距离（米），clamp ≥0。
 * 参考线延伸尾点拖动约束用——拖到射线反侧时长度为 0（贴在端点），
 * 即「只能改变延伸长度、不能改变方向」。
 */
export const projectPointOnRay = (
  originLat: number,
  originLng: number,
  bearingDeg: number,
  pointLat: number,
  pointLng: number,
): number => {
  const d = haversineDistanceM(originLat, originLng, pointLat, pointLng);
  if (d === 0) return 0;
  const delta = toRad(bearingDeg);
  const theta = toRad(initialBearingDeg(originLat, originLng, pointLat, pointLng));
  return Math.max(0, d * Math.cos(theta - delta));
};
