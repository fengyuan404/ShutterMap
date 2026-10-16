/**
 * 罗盘角度纯逻辑（§7.2）—— 拨盘拖拽的屏幕向量 → 罗盘角换算。
 * Math.atan2 返回 (-180, 180]，且 JS 的 % 保留被除数符号（-102 % 360 === -102），
 * 西半圈（180°–360°）拖拽必得负角，必须用「先 +360 再取模」归一化到 0–359 存储口径。
 */

/** 任意角度（含负角 / 超圈）四舍五入后归一化为 0–359 整数 */
export const normalizeBearing = (deg: number): number =>
  ((Math.round(deg) % 360) + 360) % 360;

/** 屏幕向量（dx 向右、dy 向下）→ 罗盘朝向：0°=正北、顺时针、0–359 整数 */
export const compassAngleFromVector = (dx: number, dy: number): number =>
  normalizeBearing((Math.atan2(dx, -dy) * 180) / Math.PI);

/** 单机位方位上限（队列① 拍板：8 个） */
export const MAX_DIRECTIONS = 8;

/**
 * 两点间初始罗盘方位角（0–359 整数，正北=0 顺时针）——大圆初始航向。
 * 与 shared/sun.ts 的 destinationPoint（正解）互逆，参考线工具（队列④）用：
 * 「A 点看向 B 点」的朝向 = 从 A 到 B 的 bearing，可反查机位朝向录入对错。
 */
export const bearingDeg = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δλ = ((lng2 - lng1) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return normalizeBearing((Math.atan2(y, x) * 180) / Math.PI);
};

/**
 * 多方位录入归一化：逐个归一化到 0–359 整数、去重、按录入顺序最多保留 MAX_DIRECTIONS 个。
 * 两端共用——表单录入与服务端入库都经这里，保证存储口径一致。
 */
export const normalizeDirectionsDeg = (list: readonly unknown[]): number[] => {
  const out: number[] = [];
  for (const v of list) {
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const d = normalizeBearing(v);
    if (!out.includes(d)) out.push(d);
    if (out.length >= MAX_DIRECTIONS) break;
  }
  return out;
};
