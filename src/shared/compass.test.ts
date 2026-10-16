import { describe, expect, it } from 'vitest';
import {
  MAX_DIRECTIONS,
  bearingDeg,
  compassAngleFromVector,
  normalizeBearing,
  normalizeDirectionsDeg,
} from './compass';

describe('normalizeBearing（§7.2 角度归一化）', () => {
  it('0–359 合法角原样保留', () => {
    expect(normalizeBearing(0)).toBe(0);
    expect(normalizeBearing(90)).toBe(90);
    expect(normalizeBearing(270)).toBe(270);
    expect(normalizeBearing(359)).toBe(359);
  });

  it('负角归一化：-102 → 258（回归：西偏南拖拽曾原样入库被契约拒绝）', () => {
    expect(normalizeBearing(-102)).toBe(258);
    expect(normalizeBearing(-90)).toBe(270);
    expect(normalizeBearing(-45)).toBe(315);
  });

  it('边界：atan2 下界 -180 → 180（正南不能得 -180）', () => {
    expect(normalizeBearing(-180)).toBe(180);
    expect(normalizeBearing(180)).toBe(180);
  });

  it('正北贴线两侧归一到 0/359，不出现 -0 或 360', () => {
    expect(normalizeBearing(-0.4)).toBe(0);
    expect(normalizeBearing(-1)).toBe(359);
    expect(normalizeBearing(359.6)).toBe(0);
  });

  it('超圈角度折回', () => {
    expect(normalizeBearing(400)).toBe(40);
    expect(normalizeBearing(-400)).toBe(320);
    expect(normalizeBearing(720)).toBe(0);
  });
});

describe('compassAngleFromVector（§7.2 拨盘拖拽）', () => {
  it('四个基本方位（屏幕坐标 dy 向下）', () => {
    expect(compassAngleFromVector(0, -1)).toBe(0); // 上 = 北
    expect(compassAngleFromVector(1, 0)).toBe(90); // 右 = 东
    expect(compassAngleFromVector(0, 1)).toBe(180); // 下 = 南
    expect(compassAngleFromVector(-1, 0)).toBe(270); // 左 = 西（旧实现得 -90）
  });

  it('西半圈拖拽不再产生负角（用户实测案例：西偏南显示 -102）', () => {
    expect(compassAngleFromVector(-0.978, 0.208)).toBe(258);
    expect(compassAngleFromVector(-0.707, -0.707)).toBe(315); // 西北
    expect(compassAngleFromVector(-0.0175, 0.9998)).toBe(181); // 南偏西贴线
    expect(compassAngleFromVector(-0.0175, -0.9998)).toBe(359); // 北偏西贴线
  });
});

describe('normalizeDirectionsDeg（队列① 多方位录入归一化）', () => {
  it('逐个归一化并保持录入顺序', () => {
    expect(normalizeDirectionsDeg([-102, 90])).toEqual([258, 90]);
    expect(normalizeDirectionsDeg([359.6, 400])).toEqual([0, 40]);
  });

  it('去重（含归一化后重复）', () => {
    expect(normalizeDirectionsDeg([90, 90])).toEqual([90]);
    expect(normalizeDirectionsDeg([90, -270])).toEqual([90]);
  });

  it('非有限数值跳过；空输入得空数组', () => {
    expect(normalizeDirectionsDeg([])).toEqual([]);
    expect(normalizeDirectionsDeg([NaN, Infinity, 45])).toEqual([45]);
    expect(normalizeDirectionsDeg(['90' as unknown, null as unknown])).toEqual([]);
  });

  it(`上限 ${MAX_DIRECTIONS} 个：超出的按顺序丢弃`, () => {
    const many = Array.from({ length: 12 }, (_, i) => i * 30);
    const out = normalizeDirectionsDeg(many);
    expect(out).toHaveLength(MAX_DIRECTIONS);
    expect(out).toEqual(many.slice(0, MAX_DIRECTIONS));
    // 重复不计入上限
    expect(normalizeDirectionsDeg([...many, ...many])).toHaveLength(MAX_DIRECTIONS);
  });
});

describe('bearingDeg（队列④ 参考线：两点间初始罗盘方位角）', () => {
  // 赤道/经线上基础方位（大圆初始航向，容差 0.5°）
  it('四个基本方位', () => {
    expect(bearingDeg(0, 0, 1, 0)).toBe(0); // 向北
    expect(bearingDeg(0, 0, 0, 1)).toBe(90); // 向东
    expect(bearingDeg(1, 0, 0, 0)).toBe(180); // 向南
    expect(bearingDeg(0, 1, 0, 0)).toBe(270); // 向西
  });

  it('往返互为反向', () => {
    const go = bearingDeg(39.9, 116.4, 39.8, 116.5);
    const back = bearingDeg(39.8, 116.5, 39.9, 116.4);
    // 两方位各自独立取整（±0.5°），互反差用环形夹角断言、容差 1.5°
    const reverse = (go + 180) % 360;
    const raw = Math.abs(reverse - back);
    const diff = raw > 180 ? 360 - raw : raw;
    expect(diff).toBeLessThanOrEqual(1.5);
  });

  it('跨 180° 经线向东仍为东（经度差取最短弧）', () => {
    expect(bearingDeg(0, 179.5, 0, -179.5)).toBe(90);
  });

  it('结果恒为 0–359 整数', () => {
    for (let i = 0; i < 8; i++) {
      const b = bearingDeg(30 + i, 100 + i * 3, 30 + i * 2, 101 + i);
      expect(Number.isInteger(b)).toBe(true);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThanOrEqual(359);
    }
  });
});
