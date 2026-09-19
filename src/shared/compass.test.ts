import { describe, expect, it } from 'vitest';
import { compassAngleFromVector, normalizeBearing } from './compass';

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
