import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SpotDTO } from '../../shared/api';
import {
  AMAP_DEFAULT_FOLDER,
  AMAP_DESC_MAX,
  AMAP_NAME_MAX,
  amapDescription,
  amapRows,
  buildAmapXlsx,
} from './amapExport';
import { readZip } from './zip';

const TEMPLATE_PATH = fileURLToPath(new URL('../assets/amap-template.xlsx', import.meta.url));

const spot = (over: Partial<SpotDTO>): SpotDTO => ({
  id: 'test0001',
  ownerId: 'owner0001',
  ownerUsername: 'owner',
  access: 'owner',
  sharedGroups: [],
  name: '测试机位',
  lat: 34.812638,
  lng: 113.677519,
  kind: 'spot',
  isExplore: false,
  directionsDeg: [225],
  fovLengthM: null,
  visitStatus: 'unvisited',
  focalMin: null,
  focalMax: null,
  tags: [],
  notes: '',
  coverPhotoId: null,
  coverThumbUrl: null,
  photoCount: 0,
  deletedAt: null,
  createdAt: '2026-10-25T00:00:00.000Z',
  updatedAt: '2026-10-25T00:00:00.000Z',
  ...over,
});

describe('amapRows 字段映射（§7.14）', () => {
  it('9 列齐备：GCJ-02 坐标、颜色随状态、描述含朝向/焦段/标签/备注', () => {
    const rows = amapRows(
      [
        spot({
          name: '黑川纪章纪念馆',
          lat: 34.814063,
          lng: 113.744108,
          directionsDeg: [90, 265],
          visitStatus: 'shot',
          focalMin: 28,
          focalMax: 75,
          tags: ['金融岛'],
          notes: '蓝调时刻最佳',
        }),
      ],
      'ShutterMap/分组',
    );
    expect(rows).toHaveLength(1);
    const [name, lng, lat, addr, color, icon1, icon2, desc, folder] = rows[0];
    expect(name).toBe('黑川纪章纪念馆');
    // 真机实测锚点（gcj02.test.ts 同源向量；输入为 6 位舍入显示值，末位允许 ±1 抖动）
    expect(parseFloat(lng)).toBeCloseTo(113.750301, 5);
    expect(parseFloat(lat)).toBeCloseTo(34.813121, 5);
    expect(addr).toBe('');
    expect(color).toBe('5'); // shot=金
    expect(icon1).toBe('');
    expect(icon2).toBe('');
    expect(desc).toBe('朝向：东90°/西265°；焦段：28-75mm；状态：已出片；标签：金融岛；备注：蓝调时刻最佳');
    expect(folder).toBe('ShutterMap/分组');
  });

  it('状态颜色映射：unvisited=1 蓝 / visited=3 青 / shot=5 金；定焦显示单值', () => {
    const rows = amapRows(
      [
        spot({ visitStatus: 'unvisited' }),
        spot({ id: 't2', visitStatus: 'visited' }),
        spot({ id: 't3', visitStatus: 'shot' }),
      ],
      AMAP_DEFAULT_FOLDER,
    );
    expect(rows.map((r) => r[4])).toEqual(['1', '3', '5']);
    const prime = amapRows([spot({ focalMin: 135, focalMax: 135 })], AMAP_DEFAULT_FOLDER);
    expect(prime[0][7]).toContain('焦段：135mm');
  });

  it('名称 40 字、描述 600 字截断；空名 → 未命名机位；备注换行替换为「；」', () => {
    const long = 'a'.repeat(60);
    const row = amapRows([spot({ name: long })], AMAP_DEFAULT_FOLDER)[0];
    expect(row[0]).toHaveLength(AMAP_NAME_MAX);
    const noisy = amapRows(
      [spot({ name: '', notes: 'x'.repeat(800) + '\n第二行' })],
      AMAP_DEFAULT_FOLDER,
    )[0];
    expect(noisy[0]).toBe('未命名机位');
    expect(noisy[7]).not.toContain('\n');
    expect(noisy[7].length).toBeLessThanOrEqual(AMAP_DESC_MAX);
    expect(noisy[7].endsWith('…')).toBe(true);
  });

  it('无朝向/无焦段/无标签/无备注时描述仍有状态字段', () => {
    expect(amapDescription(spot({ directionsDeg: [] }))).toBe('状态：未去');
  });

  it('区域标记（§7.16）：描述加【区域】前缀；空名兜底「未命名区域」', () => {
    expect(amapDescription(spot({ kind: 'area', directionsDeg: [] }))).toBe('【区域】；状态：未去');
    const row = amapRows([spot({ kind: 'area', name: '' })], AMAP_DEFAULT_FOLDER)[0];
    expect(row[0]).toBe('未命名区域');
  });

  it('探索机位（§7.17）：描述加【探索】前缀（与状态/标签等字段按序拼接）', () => {
    expect(amapDescription(spot({ isExplore: true, directionsDeg: [] }))).toBe('【探索】；状态：未去');
    const withTags = spot({ isExplore: true, directionsDeg: [], tags: ['探索转入'] });
    expect(amapDescription(withTags)).toBe('【探索】；状态：未去；标签：探索转入');
  });
});

describe('buildAmapXlsx（官方模板填数）', () => {
  it('zip 条目数与模板一致、sheet1 = 表头+数据行、示例行被替换', () => {
    const buf = buildAmapXlsx([spot({ name: '模板甲' }), spot({ id: 't2', name: '模板乙' })], 'ShutterMap');
    const templateEntries = readZip(readFileSync(TEMPLATE_PATH));
    const entries = readZip(buf);
    expect(entries.map((e) => e.name)).toEqual(templateEntries.map((e) => e.name));

    const sheet1 = entries.find((e) => e.name === 'xl/worksheets/sheet1.xml')!.data.toString('utf8');
    const rowCount = (sheet1.match(/<row /g) ?? []).length;
    expect(rowCount).toBe(3); // 表头 + 2 数据行
    expect(sheet1).toContain('模板甲');
    expect(sheet1).toContain('模板乙');
    expect(sheet1).toContain('ShutterMap');
    // 官方模板示例数据（上门修水管等）不应残留
    expect(sheet1).not.toContain('上门修水管');
    expect(sheet1).not.toContain('送货');
  });

  it('XML 转义：字段含 <>&" 时不出裸特殊字符', () => {
    const buf = buildAmapXlsx(
      [spot({ name: '甲<乙&丙"丁', notes: '备注<&>' })],
      AMAP_DEFAULT_FOLDER,
    );
    const sheet1 = readZip(buf).find((e) => e.name === 'xl/worksheets/sheet1.xml')!.data.toString('utf8');
    expect(sheet1).toContain('甲&lt;乙&amp;丙&quot;丁');
    // 裸 < 只应出现在标签语法里：文本节点中不应再有未转义的 & 
    expect(sheet1).not.toMatch(/>(?:(?!<)[^<])*&(?!amp;|lt;|gt;|quot;|apos;|#)/);
  });
});
