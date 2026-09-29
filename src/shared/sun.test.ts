import { describe, expect, it } from 'vitest';
import {
  bestLightSortKey,
  bestLightTime,
  destinationPoint,
  DIRECT_LIGHT_MAX_DIFF,
  formatHM,
  fromDateKey,
  getSunInfo,
  sortByBestLight,
  toDateKey,
} from './sun';

// 断言锚点：北京 2026-09-06（suncalc v2 实测），用 UTC 时刻断言以不依赖运行机器时区
const BJ = { lat: 39.9042, lng: 116.4074 };
const SEP6 = new Date(2026, 8, 6, 12); // 北京时间 2026-09-06 正午

/** 当天 UTC 时刻在 fromZ–toZ 分钟窗口内（'HH:MM'，指当天 UTC 时间） */
const utcMinuteOf = (d: Date | null): number => {
  expect(d).toBeInstanceOf(Date);
  return (d as Date).getUTCHours() * 60 + (d as Date).getUTCMinutes();
};
const expectUtcBetween = (d: Date | null, from: string, to: string) => {
  const [fh, fm] = from.split(':').map(Number);
  const [th, tm] = to.split(':').map(Number);
  const m = utcMinuteOf(d);
  expect(m).toBeGreaterThanOrEqual(fh * 60 + fm);
  expect(m).toBeLessThanOrEqual(th * 60 + tm);
};

describe('getSunInfo 北京 2026-09-06', () => {
  const info = getSunInfo(BJ.lat, BJ.lng, SEP6);

  it('日出日落时刻落在已知区间', () => {
    expectUtcBetween(info.sunrise, '21:43', '21:50'); // ≈ 05:47 UTC+8（次日）
    expectUtcBetween(info.sunset, '10:35', '10:42'); // ≈ 18:38 UTC+8
  });

  it('日出日落方位角为罗盘制整数（9 月北京：日出偏东北、日落偏西南）', () => {
    expect(info.sunriseAzimuth).toBeGreaterThanOrEqual(78);
    expect(info.sunriseAzimuth).toBeLessThanOrEqual(84); // 实测 81
    expect(info.sunsetAzimuth).toBeGreaterThanOrEqual(276);
    expect(info.sunsetAzimuth).toBeLessThanOrEqual(282); // 实测 279
    expect(Number.isInteger(info.sunriseAzimuth)).toBe(true);
  });

  it('黄金/蓝调四段窗口存在、有序、落在已知区间', () => {
    expect(info.goldenMorning).not.toBeNull();
    expect(info.goldenEvening).not.toBeNull();
    expect(info.blueMorning).not.toBeNull();
    expect(info.blueEvening).not.toBeNull();
    // 晨间蓝调(-6°→-4°) → 晨间黄金(-4°→+6°)，实测 21:19Z/21:29Z/22:22Z
    expectUtcBetween(info.blueMorning!.start, '21:15', '21:24');
    expectUtcBetween(info.goldenMorning!.start, '21:25', '21:34');
    expectUtcBetween(info.goldenMorning!.end, '22:18', '22:27');
    // 傍晚黄金(+6°→-4°) → 暮间蓝调(-4°→-6°)，实测 10:02Z/10:55Z/11:05Z
    expectUtcBetween(info.goldenEvening!.start, '09:58', '10:07');
    expectUtcBetween(info.goldenEvening!.end, '10:51', '11:00');
    expectUtcBetween(info.blueEvening!.end, '11:01', '11:10');
    expect(info.goldenMorning!.start.getTime()).toBeLessThan(info.goldenMorning!.end.getTime());
    expect(info.goldenEvening!.start.getTime()).toBeLessThan(info.goldenEvening!.end.getTime());
  });

  it('非极地日期 alwaysUp/alwaysDown 均为 false', () => {
    expect(info.alwaysUp).toBe(false);
    expect(info.alwaysDown).toBe(false);
  });
});

describe('bestLightTime（最佳光线时间）', () => {
  it('朝向 265°：傍晚太阳对齐，约 17:07 UTC+8、偏差 <3°', () => {
    const b = bestLightTime(BJ.lat, BJ.lng, [265], SEP6);
    expect(b).not.toBeNull();
    expectUtcBetween(b!.time, '09:00', '09:15');
    expect(b!.diff).toBeLessThan(3);
  });

  it('朝向 90°：清晨太阳对齐（先于正午）', () => {
    const b = bestLightTime(BJ.lat, BJ.lng, [90], SEP6);
    expect(b).not.toBeNull();
    expectUtcBetween(b!.time, '22:40', '22:56'); // 前一 UTC 日 ≈ 06:47 UTC+8
    expect(b!.diff).toBeLessThan(3);
  });

  it('朝向 180°：正午附近对齐', () => {
    const b = bestLightTime(BJ.lat, BJ.lng, [180], SEP6);
    expect(b).not.toBeNull();
    expectUtcBetween(b!.time, '04:05', '04:20'); // 太阳正午 ≈ 04:12Z
    expect(b!.diff).toBeLessThan(3);
  });

  it('朝北 10°：北京 9 月无正面直射（最小偏差远超阈值）', () => {
    const b = bestLightTime(BJ.lat, BJ.lng, [10], SEP6);
    expect(b).not.toBeNull();
    expect(b!.diff).toBeGreaterThan(60);
    expect(b!.diff).toBeGreaterThan(DIRECT_LIGHT_MAX_DIFF);
  });

  it('未记录朝向（null / 空数组）返回 null', () => {
    expect(bestLightTime(BJ.lat, BJ.lng, null, SEP6)).toBeNull();
    expect(bestLightTime(BJ.lat, BJ.lng, [], SEP6)).toBeNull();
  });

  it('多方位（队列①）：取各朝向夹角最小值的全程最优（任一朝向对准即算）', () => {
    const east = bestLightTime(BJ.lat, BJ.lng, [90], SEP6)!;
    const west = bestLightTime(BJ.lat, BJ.lng, [265], SEP6)!;
    const both = bestLightTime(BJ.lat, BJ.lng, [90, 265], SEP6)!;
    // 结果不劣于任一单方位
    expect(both.diff).toBeLessThanOrEqual(east.diff + 1e-9);
    expect(both.diff).toBeLessThanOrEqual(west.diff + 1e-9);
    expect(both.diff).toBeLessThan(3);
    // 且时间落在两个对齐时刻之一（质量接近时先到者胜）
    const ms = both.time.getTime();
    const near = (t: Date) => Math.abs(ms - t.getTime()) < 2 * 60_000;
    expect(near(east.time) || near(west.time)).toBe(true);
  });

  it('多方位含未记录朝向时仍按有效方位计算', () => {
    const b = bestLightTime(BJ.lat, BJ.lng, [10, 265], SEP6);
    expect(b).not.toBeNull();
    expect(b!.diff).toBeLessThan(3);
  });
});

describe('极昼容错（斯瓦尔巴 78.2°N 夏至）', () => {
  const polarDate = new Date(2026, 5, 21, 12);
  const info = getSunInfo(78.2, 15.6, polarDate);

  it('标记 alwaysUp、日出日落与各窗口为 null，不抛错', () => {
    expect(info.alwaysUp).toBe(true);
    expect(info.sunrise).toBeNull();
    expect(info.sunset).toBeNull();
    expect(info.sunriseAzimuth).toBeNull();
    expect(info.goldenEvening).toBeNull();
    expect(info.blueMorning).toBeNull();
  });

  it('bestLightTime 返回 null', () => {
    expect(bestLightTime(78.2, 15.6, [180], polarDate)).toBeNull();
  });
});

describe('sortByBestLight', () => {
  const spots = [
    { id: 'a', directionsDeg: [265] }, // ≈ 17:07
    { id: 'b', directionsDeg: [90] }, // ≈ 06:47
    { id: 'c', directionsDeg: [180] }, // ≈ 12:17
    { id: 'd', directionsDeg: [] }, // 未记录 → 沉底
    { id: 'e', directionsDeg: [10] }, // 无直射 → 沉底
  ];
  const bestById = new Map(
    spots.map((s) => [s.id, bestLightTime(BJ.lat, BJ.lng, s.directionsDeg, SEP6)]),
  );

  it('有直射的按最佳光线时刻升序，无直射/无朝向沉底且保持原相对顺序', () => {
    const sorted = sortByBestLight(spots, bestById);
    expect(sorted.map((s) => s.id)).toEqual(['b', 'c', 'a', 'd', 'e']);
  });

  it('bestLightSortKey：无值或超阈值沉底，有直射取时刻', () => {
    expect(bestLightSortKey(null)).toBe(Number.POSITIVE_INFINITY);
    expect(bestLightSortKey({ time: new Date(1000), diff: DIRECT_LIGHT_MAX_DIFF + 1 })).toBe(
      Number.POSITIVE_INFINITY,
    );
    expect(bestLightSortKey({ time: new Date(1000), diff: DIRECT_LIGHT_MAX_DIFF })).toBe(1000);
  });
});

describe('destinationPoint（方位线球面正解）', () => {
  it('赤道上向北 1km：仅纬度北移', () => {
    const [lat, lng] = destinationPoint(0, 0, 0, 1000);
    const expectDeg = (1000 / 6_371_000) * (180 / Math.PI);
    expect(Math.abs(lat - expectDeg)).toBeLessThan(1e-6);
    expect(Math.abs(lng)).toBeLessThan(1e-9);
  });

  it('赤道上向东 1km：仅经度东移', () => {
    const [lat, lng] = destinationPoint(0, 0, 90, 1000);
    const expectDeg = (1000 / 6_371_000) * (180 / Math.PI);
    expect(Math.abs(lng - expectDeg)).toBeLessThan(1e-6);
    expect(Math.abs(lat)).toBeLessThan(1e-9);
  });

  it('北京向北 1km：纬度增加、经度不变', () => {
    const [lat, lng] = destinationPoint(BJ.lat, BJ.lng, 0, 1000);
    expect(lat).toBeGreaterThan(BJ.lat);
    expect(Math.abs(lng - BJ.lng)).toBeLessThan(1e-9);
  });
});

describe('日期键与格式化', () => {
  it('toDateKey/fromDateKey 往返，且取当地正午', () => {
    const key = toDateKey(new Date(2026, 8, 6, 12));
    expect(key).toBe('2026-09-06');
    const d = fromDateKey(key);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(8);
    expect(d.getDate()).toBe(6);
    expect(d.getHours()).toBe(12);
  });

  it('非法/清空输入回退今天', () => {
    const today = new Date();
    for (const bad of ['', 'not-a-date', '2026-13-99', undefined, null]) {
      const d = fromDateKey(bad as string | null | undefined);
      expect(Number.isNaN(d.getTime())).toBe(false);
      expect(d.getDate()).toBe(today.getDate());
    }
  });

  it('formatHM 输出零填充 HH:MM（本地时区）', () => {
    expect(formatHM(new Date(2026, 8, 6, 5, 7))).toBe('05:07');
    expect(formatHM(new Date(2026, 8, 6, 18, 41))).toBe('18:41');
  });
});
