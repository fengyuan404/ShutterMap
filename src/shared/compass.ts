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
