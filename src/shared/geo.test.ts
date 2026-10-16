import { describe, expect, it } from 'vitest';
import { haversineDistanceM, initialBearingDeg, projectPointOnRay } from './geo';
import { destinationPoint } from './sun';

describe('haversineDistanceM', () => {
  it('同点距离为 0', () => {
    expect(haversineDistanceM(34.75, 113.65, 34.75, 113.65)).toBe(0);
  });

  it('1° 纬度 ≈ 111.19km（赤道与中纬一致）', () => {
    expect(haversineDistanceM(0, 0, 1, 0) / 1000).toBeCloseTo(111.19, 0);
    expect(haversineDistanceM(34, 113, 35, 113) / 1000).toBeCloseTo(111.19, 0);
  });

  it('经度距离随纬度收缩：34.75°N 处 0.01° ≈ 0.91km', () => {
    const d = haversineDistanceM(34.75, 113.65, 34.75, 113.66);
    expect(d).toBeGreaterThan(900);
    expect(d).toBeLessThan(925);
  });
});

describe('initialBearingDeg', () => {
  it('四方位锚点：北 0 / 东 90 / 南 180 / 西 270', () => {
    expect(initialBearingDeg(0, 0, 1, 0)).toBeCloseTo(0, 6);
    expect(initialBearingDeg(0, 0, 0, 1)).toBeCloseTo(90, 6);
    expect(initialBearingDeg(1, 0, 0, 0)).toBeCloseTo(180, 6);
    expect(initialBearingDeg(0, 1, 0, 0)).toBeCloseTo(270, 6);
  });

  it('与 destinationPoint 互逆：任意方位/距离的终点回算航向一致', () => {
    const [la, ln] = destinationPoint(34.75, 113.65, 137.5, 5000);
    expect(initialBearingDeg(34.75, 113.65, la, ln)).toBeCloseTo(137.5, 6);
  });
});

describe('projectPointOnRay（队列⑦：延伸尾点拖动约束）', () => {
  const O = [34.75, 113.65] as const;
  const B = 48;

  it('射线上点 → 沿轨距离 = 到原点距离', () => {
    const p = destinationPoint(O[0], O[1], B, 800);
    expect(projectPointOnRay(O[0], O[1], B, p[0], p[1])).toBeCloseTo(800, 3);
  });

  it('偏射点 → 沿轨分量 = d·cos(偏角)', () => {
    const d = 800;
    const p = destinationPoint(O[0], O[1], B + 10, d);
    expect(projectPointOnRay(O[0], O[1], B, p[0], p[1])).toBeCloseTo(
      d * Math.cos((10 * Math.PI) / 180),
      1,
    );
  });

  it('射线反侧点 clamp 到 0（只能变长度、不能变方向）', () => {
    const p = destinationPoint(O[0], O[1], B + 180, 800);
    expect(projectPointOnRay(O[0], O[1], B, p[0], p[1])).toBe(0);
  });

  it('垂直偏移 90° → 沿轨 ≈ 0', () => {
    const p = destinationPoint(O[0], O[1], B + 90, 500);
    expect(projectPointOnRay(O[0], O[1], B, p[0], p[1])).toBeLessThan(1);
  });

  it('往返一致：destinationPoint 生成的终点投影回原长度', () => {
    for (const b of [0, 90, 180, 270, 350]) {
      for (const L of [10, 500, 10_000]) {
        const p = destinationPoint(O[0], O[1], b, L);
        expect(projectPointOnRay(O[0], O[1], b, p[0], p[1])).toBeCloseTo(L, 3);
      }
    }
  });
});
