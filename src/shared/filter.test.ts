import { describe, expect, it } from 'vitest';
import {
  angleDiff,
  focalQueryRange,
  inSector,
  rangesOverlap,
  spotFocalRange,
  spotMatchesQuery,
} from './filter';
import type { FilterableSpot } from './filter';

const spot = (over: Partial<FilterableSpot> = {}): FilterableSpot => ({
  name: '',
  notes: '',
  tags: [],
  kind: 'spot',
  isExplore: false,
  directionsDeg: [],
  focalMin: null,
  focalMax: null,
  visitStatus: 'unvisited',
  ...over,
});

describe('角度与扇区（§7.2）', () => {
  it('angleDiff 取最小夹角', () => {
    expect(angleDiff(350, 10)).toBe(20);
    expect(angleDiff(0, 359)).toBe(1);
    expect(angleDiff(180, 0)).toBe(180);
  });

  it('N 扇区环形跨越 0°', () => {
    expect(inSector(0, 0)).toBe(true);
    expect(inSector(22, 0)).toBe(true);
    expect(inSector(338, 0)).toBe(true);
    expect(inSector(25, 0)).toBe(false);
  });

  it('各扇区边界', () => {
    expect(inSector(45, 45)).toBe(true); // NE 中心
    expect(inSector(67, 45)).toBe(true);
    expect(inSector(68, 45)).toBe(false);
    expect(inSector(270, 270)).toBe(true); // W
  });
});

describe('焦段区间匹配（§7.3）', () => {
  it('查询区间：只向上放宽最长端，最广端不动；反向录入自动交换', () => {
    expect(focalQueryRange(28, 75)).toEqual([28, 75]);
    const [, hi] = focalQueryRange(28, 75, 0.1);
    expect(hi).toBeCloseTo(82.5, 6);
    expect(focalQueryRange(28, 75, 0.2)[1]).toBeCloseTo(90, 6);
    expect(focalQueryRange(28, 75, 1)[1]).toBeCloseTo(150, 6);
    // 超过 100% 按 100% 收口
    expect(focalQueryRange(28, 75, 2)[1]).toBeCloseTo(150, 6);
    expect(focalQueryRange(28, 75, 0.1)[0]).toBe(28);
    expect(focalQueryRange(75, 28, 0.1)).toEqual([28, focalQueryRange(28, 75, 0.1)[1]]);
    // 非法/负容差降级为不放宽
    expect(focalQueryRange(28, 75, -0.1)).toEqual([28, 75]);
  });

  it('机位区间与查询区间有交集即命中', () => {
    // 目标 28–75 +10% → [28, 82.5]
    expect(rangesOverlap([28, 75], 28, 82.5)).toBe(true);
    expect(rangesOverlap([24, 26], 28, 82.5)).toBe(false);
    expect(rangesOverlap([83, 200], 28, 82.5)).toBe(false);
  });

  it('缺 max 视为定焦，缺 min 视为 max，全缺为未记录', () => {
    expect(spotFocalRange(200, null)).toEqual([200, 200]);
    expect(spotFocalRange(null, 24)).toEqual([24, 24]);
    expect(spotFocalRange(null, null)).toBeNull();
  });

  it('spotMatchesQuery：焦段范围两端都填才生效，只放宽最长端', () => {
    const q = { focalMin: 28, focalMax: 75 };
    // 与 [28,75] 有交集：35–75 拍不到 28，但按「有交集就算」仍命中（用户拍板）
    expect(spotMatchesQuery(spot({ focalMin: 28, focalMax: 75 }), q)).toBe(true);
    expect(spotMatchesQuery(spot({ focalMin: 24, focalMax: 70 }), q)).toBe(true);
    expect(spotMatchesQuery(spot({ focalMin: 35, focalMax: 75 }), q)).toBe(true);
    expect(spotMatchesQuery(spot({ focalMin: 28, focalMax: 200 }), q)).toBe(true);
    // 最广端不放宽：24–26 不与 [28,75] 相交
    expect(spotMatchesQuery(spot({ focalMin: 24, focalMax: 26 }), q)).toBe(false);
    // 76–200 与 [28,75] 不相交；+10% 后与 [28,82.5] 相交
    expect(spotMatchesQuery(spot({ focalMin: 76, focalMax: 200 }), q)).toBe(false);
    expect(
      spotMatchesQuery(spot({ focalMin: 76, focalMax: 200 }), { ...q, focalMaxTolerance: 0.1 }),
    ).toBe(true);
    expect(
      spotMatchesQuery(spot({ focalMin: 83, focalMax: 200 }), { ...q, focalMaxTolerance: 0.1 }),
    ).toBe(false);
    // 自定义 20%：上限 90，83–200 与 [28,90] 相交 → 命中
    expect(
      spotMatchesQuery(spot({ focalMin: 83, focalMax: 200 }), { ...q, focalMaxTolerance: 0.2 }),
    ).toBe(true);
    // 反向输入按同一范围处理
    expect(
      spotMatchesQuery(spot({ focalMin: 28, focalMax: 75 }), { focalMin: 75, focalMax: 28 }),
    ).toBe(true);
  });

  it('spotMatchesQuery：只填一端视为未启用；未记录焦段不命中', () => {
    expect(spotMatchesQuery(spot({ focalMin: 300, focalMax: 500 }), { focalMin: 28 })).toBe(true);
    expect(spotMatchesQuery(spot({ focalMin: 300, focalMax: 500 }), { focalMax: 75 })).toBe(true);
    expect(spotMatchesQuery(spot(), { focalMin: 28, focalMax: 75 })).toBe(false);
  });

  it('spotMatchesQuery：仅定焦（归一化 min=max），可与范围 AND', () => {
    expect(spotMatchesQuery(spot({ focalMin: 50, focalMax: 50 }), { primeOnly: true })).toBe(true);
    // 只录一端按现有语义也视为单值
    expect(spotMatchesQuery(spot({ focalMin: 50, focalMax: null }), { primeOnly: true })).toBe(true);
    expect(spotMatchesQuery(spot({ focalMin: 24, focalMax: 70 }), { primeOnly: true })).toBe(false);
    expect(spotMatchesQuery(spot(), { primeOnly: true })).toBe(false);
    // 与焦段范围 AND：50 定焦命中 28–75，24–70 变焦不命中
    expect(
      spotMatchesQuery(spot({ focalMin: 50, focalMax: 50 }), {
        focalMin: 28,
        focalMax: 75,
        primeOnly: true,
      }),
    ).toBe(true);
    expect(
      spotMatchesQuery(spot({ focalMin: 24, focalMax: 70 }), {
        focalMin: 28,
        focalMax: 75,
        primeOnly: true,
      }),
    ).toBe(false);
  });

  it('spotMatchesQuery：快捷档位', () => {
    expect(spotMatchesQuery(spot({ focalMin: 14, focalMax: 24 }), { focalBand: 'wide' })).toBe(true);
    expect(spotMatchesQuery(spot({ focalMin: 50, focalMax: 50 }), { focalBand: 'wide' })).toBe(false);
    expect(spotMatchesQuery(spot({ focalMin: 400, focalMax: 600 }), { focalBand: 'supertele' })).toBe(true);
    expect(spotMatchesQuery(spot({ focalMin: 100, focalMax: 100 }), { focalBand: 'tele' })).toBe(true);
  });
});

describe('标签 / 关键词 / 组合', () => {
  it('标签 AND 语义', () => {
    const s = spot({ tags: ['城市', '日落'] });
    expect(spotMatchesQuery(s, { tags: ['城市'] })).toBe(true);
    expect(spotMatchesQuery(s, { tags: ['城市', '日落'] })).toBe(true);
    expect(spotMatchesQuery(s, { tags: ['城市', '星空'] })).toBe(false);
  });

  it('关键词匹配名称与备注（不区分大小写）', () => {
    const s = spot({ name: '国贸桥 天桥', notes: '蓝调时刻车流最佳' });
    expect(spotMatchesQuery(s, { q: '国贸' })).toBe(true);
    expect(spotMatchesQuery(s, { q: '蓝调' })).toBe(true);
    expect(spotMatchesQuery(s, { q: 'CBD' })).toBe(false);
  });

  it('多条件 AND，且未记录朝向不命中朝向筛选', () => {
    const s = spot({ name: '机位A', directionsDeg: [270], focalMin: 70, focalMax: 200, tags: ['日落'] });
    expect(spotMatchesQuery(s, { q: '机位', directionSectors: ['W'], focalBand: 'tele', tags: ['日落'] })).toBe(true);
    expect(spotMatchesQuery(s, { directionSectors: ['W'], tags: ['日出'] })).toBe(false);
    expect(spotMatchesQuery(spot({ directionsDeg: [] }), { directionSectors: ['N'] })).toBe(false);
  });

  it('多方位（队列①）：任一朝向命中任一所选扇区即算命中', () => {
    const s = spot({ directionsDeg: [90, 270] }); // 东 + 西
    expect(spotMatchesQuery(s, { directionSectors: ['E'] })).toBe(true);
    expect(spotMatchesQuery(s, { directionSectors: ['W'] })).toBe(true);
    expect(spotMatchesQuery(s, { directionSectors: ['E', 'W'] })).toBe(true);
    expect(spotMatchesQuery(s, { directionSectors: ['N'] })).toBe(false);
    // 环形边界：350° 落 N 扇区
    expect(spotMatchesQuery(spot({ directionsDeg: [90, 350] }), { directionSectors: ['N'] })).toBe(true);
  });

  it('拍摄状态（队列③，2026-10 改多选）：命中任一，缺省/空数组不筛', () => {
    expect(spotMatchesQuery(spot({ visitStatus: 'shot' }), { visitStatuses: ['shot'] })).toBe(true);
    expect(spotMatchesQuery(spot({ visitStatus: 'shot' }), { visitStatuses: ['visited'] })).toBe(false);
    expect(spotMatchesQuery(spot(), { visitStatuses: ['unvisited'] })).toBe(true);
    // 多选 OR：同时选中两种状态
    expect(spotMatchesQuery(spot({ visitStatus: 'visited' }), { visitStatuses: ['visited', 'shot'] })).toBe(true);
    expect(spotMatchesQuery(spot({ visitStatus: 'shot' }), { visitStatuses: ['visited', 'shot'] })).toBe(true);
    expect(spotMatchesQuery(spot({ visitStatus: 'unvisited' }), { visitStatuses: ['visited', 'shot'] })).toBe(false);
    // 三种全选 = 状态条件不筛
    expect(
      spotMatchesQuery(spot({ visitStatus: 'unvisited' }), {
        visitStatuses: ['unvisited', 'visited', 'shot'],
      }),
    ).toBe(true);
    // 空数组不筛
    expect(spotMatchesQuery(spot({ visitStatus: 'shot' }), { visitStatuses: [] })).toBe(true);
    // 与其他条件 AND
    expect(
      spotMatchesQuery(spot({ visitStatus: 'shot', focalMin: 100, focalMax: 100 }), {
        visitStatuses: ['visited', 'shot'],
        focalBand: 'tele',
      }),
    ).toBe(true);
    expect(
      spotMatchesQuery(spot({ visitStatus: 'visited', focalMin: 100, focalMax: 100 }), {
        visitStatuses: ['shot'],
        focalBand: 'tele',
      }),
    ).toBe(false);
  });

  it('标记类型（区域标记 §7.16）：命中任一选中类型（OR），缺省/空数组/双全选不筛', () => {
    expect(spotMatchesQuery(spot({ kind: 'area' }), { kinds: ['area'] })).toBe(true);
    expect(spotMatchesQuery(spot({ kind: 'spot' }), { kinds: ['area'] })).toBe(false);
    expect(spotMatchesQuery(spot({ kind: 'spot' }), { kinds: ['spot'] })).toBe(true);
    // 多选 OR：同时选中两种类型
    expect(spotMatchesQuery(spot({ kind: 'area' }), { kinds: ['spot', 'area'] })).toBe(true);
    expect(spotMatchesQuery(spot({ kind: 'spot' }), { kinds: ['spot', 'area'] })).toBe(true);
    // 双全选 = 类型条件不筛（对任何 kind 都命中）
    expect(spotMatchesQuery(spot({ kind: 'area' }), { kinds: ['area', 'spot'] })).toBe(true);
    // 缺省 / 空数组不筛
    expect(spotMatchesQuery(spot({ kind: 'area' }), {})).toBe(true);
    expect(spotMatchesQuery(spot({ kind: 'spot' }), { kinds: [] })).toBe(true);
    // 与其他条件 AND：区域 + 状态组合
    expect(
      spotMatchesQuery(spot({ kind: 'area', visitStatus: 'shot' }), {
        kinds: ['area'],
        visitStatuses: ['shot'],
      }),
    ).toBe(true);
    expect(
      spotMatchesQuery(spot({ kind: 'area', visitStatus: 'unvisited' }), {
        kinds: ['area'],
        visitStatuses: ['shot'],
      }),
    ).toBe(false);
    expect(
      spotMatchesQuery(spot({ kind: 'spot', visitStatus: 'shot' }), {
        kinds: ['area'],
        visitStatuses: ['shot'],
      }),
    ).toBe(false);
  });

  it('探索机位（§7.17）：机位/探索/区域同层多选 OR；机位不含探索，探索加入不减少结果', () => {
    // 探索单独筛选
    expect(spotMatchesQuery(spot({ isExplore: true }), { explore: true })).toBe(true);
    expect(spotMatchesQuery(spot({ isExplore: false }), { explore: true })).toBe(false);
    // 机位 = 正式机位（不含探索）
    expect(spotMatchesQuery(spot({ kind: 'spot', isExplore: false }), { kinds: ['spot'] })).toBe(true);
    expect(spotMatchesQuery(spot({ kind: 'spot', isExplore: true }), { kinds: ['spot'] })).toBe(false);
    // 机位 + 探索 = 两者并集（用户反馈修正的核心：加选探索不能只剩探索）
    expect(
      spotMatchesQuery(spot({ kind: 'spot', isExplore: false }), { kinds: ['spot'], explore: true }),
    ).toBe(true);
    expect(
      spotMatchesQuery(spot({ kind: 'spot', isExplore: true }), { kinds: ['spot'], explore: true }),
    ).toBe(true);
    // 区域不因探索/机位选中而命中
    expect(
      spotMatchesQuery(spot({ kind: 'area', isExplore: false }), { kinds: ['spot'], explore: true }),
    ).toBe(false);
    // 三类全选 = 不筛（任何标记都命中）
    expect(spotMatchesQuery(spot({ kind: 'spot', isExplore: false }), { kinds: ['spot', 'area'], explore: true })).toBe(true);
    expect(spotMatchesQuery(spot({ kind: 'spot', isExplore: true }), { kinds: ['spot', 'area'], explore: true })).toBe(true);
    expect(spotMatchesQuery(spot({ kind: 'area', isExplore: false }), { kinds: ['spot', 'area'], explore: true })).toBe(true);
    // 缺省不筛
    expect(spotMatchesQuery(spot({ isExplore: true }), {})).toBe(true);
    expect(spotMatchesQuery(spot({ isExplore: false }), { explore: false })).toBe(true);
    // 与其他条件 AND：探索 + 状态
    expect(
      spotMatchesQuery(spot({ isExplore: true, visitStatus: 'unvisited' }), {
        explore: true,
        visitStatuses: ['unvisited'],
      }),
    ).toBe(true);
    expect(
      spotMatchesQuery(spot({ isExplore: true, visitStatus: 'shot' }), {
        explore: true,
        visitStatuses: ['unvisited'],
      }),
    ).toBe(false);
  });
});
