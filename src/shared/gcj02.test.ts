import { describe, expect, it } from 'vitest';
import { wgs84ToGcj02 } from './gcj02';

describe('wgs84ToGcj02（导出输出端坐标转换）', () => {
  it('郑州三个真机实测锚点（2026-10 高德卫星图核对零目视偏差；输入取 6 位舍入显示值，5 位小数内吻合）', () => {
    const anchors: Array<[wgsLat: number, wgsLng: number, gcjLat: number, gcjLng: number]> = [
      [34.812638, 113.677519, 34.81161, 113.683651],
      [34.814063, 113.744108, 34.813121, 113.750301],
      [34.820845, 113.716875, 34.81989, 113.723062],
    ];
    for (const [lat, lng, gLat, gLng] of anchors) {
      const g = wgs84ToGcj02(lat, lng);
      expect(g.lat).toBeCloseTo(gLat, 5);
      expect(g.lng).toBeCloseTo(gLng, 5);
    }
  });

  it('境外坐标原样直通（GCJ-02 仅定义于中国境内）', () => {
    const tokyo = wgs84ToGcj02(35.681236, 139.767125);
    expect(tokyo).toEqual({ lat: 35.681236, lng: 139.767125 });
    const ny = wgs84ToGcj02(40.7128, -74.006);
    expect(ny).toEqual({ lat: 40.7128, lng: -74.006 });
  });

  it('中国境内偏移量级合理（<1km、以向东为主）', () => {
    const sh = wgs84ToGcj02(31.2304, 121.4737);
    const dLatM = Math.abs(sh.lat - 31.2304) * 111_320;
    const dLngM =
      (sh.lng - 121.4737) * 111_320 * Math.cos((31.2304 * Math.PI) / 180);
    expect(dLatM).toBeGreaterThan(0);
    expect(dLatM).toBeLessThan(1000);
    expect(dLngM).toBeGreaterThan(0);
    expect(dLngM).toBeLessThan(1000);
  });
});
