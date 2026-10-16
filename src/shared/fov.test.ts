import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FOV_LENGTH_M,
  MAX_FOV_LENGTH_M,
  MIN_FOV_LENGTH_M,
  fovConePoints,
  fovFocalOptions,
  fovLengthToSlider,
  horizontalFovDeg,
  resolveFovLengthM,
  sliderToFovLength,
} from './fov';

describe('horizontalFovDeg（全画幅公式锚点，DEVELOPMENT.md §2.2）', () => {
  it.each([
    [24, 73.7],
    [70, 28.8],
    [200, 10.3],
  ])('%imm ≈ %f°', (focal, expected) => {
    expect(horizontalFovDeg(focal)).toBeCloseTo(expected, 1);
  });

  it('焦段越长视场越窄（单调）', () => {
    expect(horizontalFovDeg(24)).toBeGreaterThan(horizontalFovDeg(70));
    expect(horizontalFovDeg(70)).toBeGreaterThan(horizontalFovDeg(200));
  });
});

describe('fovFocalOptions', () => {
  it('区间两端升序（大小端录反也归序）', () => {
    expect(fovFocalOptions(70, 24)).toEqual([24, 70]);
  });
  it('定焦去重为单个', () => {
    expect(fovFocalOptions(35, 35)).toEqual([35]);
  });
  it('只录一端视为定焦值', () => {
    expect(fovFocalOptions(24, null)).toEqual([24]);
    expect(fovFocalOptions(null, 200)).toEqual([200]);
  });
  it('未记录返回空', () => {
    expect(fovFocalOptions(null, null)).toEqual([]);
  });
});

describe('fovConePoints', () => {
  const R = 1000;

  it('首点为圆心，点数 = 圆心 + 16 段弧 + 1', () => {
    const pts = fovConePoints(39.9, 116.4, 0, 30, R);
    expect(pts[0]).toEqual([39.9, 116.4]);
    expect(pts).toHaveLength(18);
  });

  it('朝向 0、张角 30°：弧起点偏西北、终点偏东北，左右对称', () => {
    const pts = fovConePoints(39.9, 116.4, 0, 30, R);
    const [startLat, startLng] = pts[1];
    const [endLat, endLng] = pts[pts.length - 1];
    expect(startLat).toBeGreaterThan(39.9);
    expect(endLat).toBeGreaterThan(39.9);
    expect(startLng).toBeLessThan(116.4);
    expect(endLng).toBeGreaterThan(116.4);
    expect(Math.abs(startLat - endLat)).toBeLessThan(1e-8);
    expect(Math.abs(Math.abs(startLng - 116.4) - Math.abs(endLng - 116.4))).toBeLessThan(1e-8);
  });

  it('弧上各点距圆心 ≈ radiusM', () => {
    const pts = fovConePoints(39.9, 116.4, 45, 74, R);
    const mPerDegLat = 111_320;
    const mPerDegLng = 111_320 * Math.cos((39.9 * Math.PI) / 180);
    for (const [la, ln] of pts.slice(1)) {
      const d = Math.hypot((la - 39.9) * mPerDegLat, (ln - 116.4) * mPerDegLng);
      expect(Math.abs(d - R)).toBeLessThan(20); // 米/度近似误差 <20m
    }
  });

  it('朝向 90°：弧中点在正东（大圆路径纬度仅微降、经度增加）', () => {
    const pts = fovConePoints(39.9, 116.4, 90, 30, R);
    const mid = pts[1 + 8]; // 第 8/16 段 = 角平分线方向
    expect(Math.abs(mid[0] - 39.9)).toBeLessThan(1e-5); // 1km 大圆纬度漂移 ~6e-7°
    expect(mid[1]).toBeGreaterThan(116.4);
  });

  it('朝向跨 0°（350° + 30° 张角）：弧从北偏西扫到北偏东、中点在 350° 方位', () => {
    const pts = fovConePoints(39.9, 116.4, 350, 30, R);
    const [startLat, startLng] = pts[1]; // 335°
    const [midLat, midLng] = pts[1 + 8]; // 350°
    const [endLat, endLng] = pts[pts.length - 1]; // 5°
    for (const la of [startLat, midLat, endLat]) expect(la).toBeGreaterThan(39.9);
    expect(startLng).toBeLessThan(midLng);
    expect(midLng).toBeLessThan(116.4); // 350° 在北偏西
    expect(endLng).toBeGreaterThan(116.4); // 5° 在北偏东
  });
});

describe('resolveFovLengthM（队列②：锥长归一）', () => {
  it('null / undefined / 非有限值 → 默认 500m', () => {
    expect(resolveFovLengthM(null)).toBe(DEFAULT_FOV_LENGTH_M);
    expect(resolveFovLengthM(undefined)).toBe(DEFAULT_FOV_LENGTH_M);
    expect(resolveFovLengthM(Number.NaN)).toBe(DEFAULT_FOV_LENGTH_M);
  });

  it('合法值原样透传（含上下限边界）', () => {
    expect(resolveFovLengthM(800)).toBe(800);
    expect(resolveFovLengthM(MIN_FOV_LENGTH_M)).toBe(MIN_FOV_LENGTH_M);
    expect(resolveFovLengthM(MAX_FOV_LENGTH_M)).toBe(MAX_FOV_LENGTH_M);
  });

  it('越界 clamp（脏数据防御，不崩 UI）', () => {
    expect(resolveFovLengthM(5)).toBe(MIN_FOV_LENGTH_M);
    expect(resolveFovLengthM(20_000)).toBe(MAX_FOV_LENGTH_M);
    expect(resolveFovLengthM(-100)).toBe(MIN_FOV_LENGTH_M);
  });
});

describe('锥长滑块换算（优化队列⑥，拍板：线性刻度）', () => {
  it('两端与中点映射：t=0→10m、t=1→10000m、t=0.5→5005m', () => {
    expect(sliderToFovLength(0)).toBe(MIN_FOV_LENGTH_M);
    expect(sliderToFovLength(1)).toBe(MAX_FOV_LENGTH_M);
    expect(sliderToFovLength(0.5)).toBe(Math.round(10 + 0.5 * 9990));
  });

  it('线性：等距 t 变化 → 等距米数变化', () => {
    // 取不落在 .5 取整分界上的采样点（0.25/0.5/0.75 会因 Math.round 半入产生 ±1m 误差）
    const d1 = sliderToFovLength(0.4) - sliderToFovLength(0.2);
    const d2 = sliderToFovLength(0.6) - sliderToFovLength(0.4);
    expect(d1).toBe(1998);
    expect(d2).toBe(d1);
  });

  it('t 越界 clamp，非有限值回退默认 500m', () => {
    expect(sliderToFovLength(-0.2)).toBe(MIN_FOV_LENGTH_M);
    expect(sliderToFovLength(1.4)).toBe(MAX_FOV_LENGTH_M);
    expect(sliderToFovLength(Number.NaN)).toBe(DEFAULT_FOV_LENGTH_M);
  });

  it('反向换算：10→0、10000→1、500≈0.0490；null/脏值按默认 500m 折算', () => {
    expect(fovLengthToSlider(10)).toBe(0);
    expect(fovLengthToSlider(10_000)).toBe(1);
    expect(fovLengthToSlider(500)).toBeCloseTo(490 / 9990, 6);
    expect(fovLengthToSlider(null)).toBeCloseTo(490 / 9990, 6);
    expect(fovLengthToSlider(Number.NaN)).toBeCloseTo(490 / 9990, 6);
    expect(fovLengthToSlider(20_000)).toBe(1); // 越界先经 resolve clamp
  });

  it('往返一致：米 → 滑块位置 → 米 精确还原', () => {
    for (const m of [10, 200, 500, 1000, 2000, 5005, 10000]) {
      expect(sliderToFovLength(fovLengthToSlider(m))).toBe(m);
    }
  });
});
