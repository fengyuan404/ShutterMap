import { describe, expect, it } from 'vitest';
import { UNCLUSTER_ZOOM, clusterCellSize, clusterSpots } from './cluster';
import type { SpotDTO } from './api';

const spot = (over: Partial<SpotDTO> = {}): SpotDTO => ({
  id: 's1',
  name: '',
  lat: 0,
  lng: 0,
  directionDeg: null,
  focalMin: null,
  focalMax: null,
  tags: [],
  notes: '',
  coverPhotoId: null,
  coverThumbUrl: null,
  photoCount: 0,
  deletedAt: null,
  createdAt: '',
  updatedAt: '',
  ...over,
});

describe('网格聚合（§7.9）', () => {
  it('zoom 达到阈值时全部原样返回 single，不聚合', () => {
    const spots = [
      spot({ id: 'a', lat: 39.9, lng: 116.4 }),
      spot({ id: 'b', lat: 39.901, lng: 116.401 }),
    ];
    const groups = clusterSpots(spots, UNCLUSTER_ZOOM);
    expect(groups).toHaveLength(2);
    expect(groups.every((g) => g.kind === 'single')).toBe(true);
  });

  it('相邻机位合并成簇，质心为平均值', () => {
    const bj = spot({ id: 'bj', lat: 39.9, lng: 116.4 });
    const tj = spot({ id: 'tj', lat: 39.1, lng: 117.2 });
    const sh = spot({ id: 'sh', lat: 31.2, lng: 121.5 });
    const groups = clusterSpots([bj, tj, sh], 3);
    const clusters = groups.filter((g) => g.kind === 'cluster');
    const singles = groups.filter((g) => g.kind === 'single');
    expect(clusters).toHaveLength(1);
    expect(singles).toHaveLength(1);
    const c = clusters[0];
    expect(c.spots.map((s) => s.id).sort()).toEqual(['bj', 'tj']);
    expect(c.lat).toBeCloseTo(39.5, 5);
    expect(c.lng).toBeCloseTo(116.8, 5);
    expect(c.cellKey).toBeTruthy();
  });

  it('网格内只有一个机位时保持 single（不显示数字 1）', () => {
    const groups = clusterSpots([spot({ lat: 39.9, lng: 116.4 })], 3);
    expect(groups).toHaveLength(1);
    expect(groups[0].kind).toBe('single');
  });

  it('统计簇内已删除机位数', () => {
    const spots = [
      spot({ id: 'a', lat: 39.9, lng: 116.4, deletedAt: null }),
      spot({ id: 'b', lat: 39.1, lng: 117.2, deletedAt: '2026-09-01T00:00:00Z' }),
      spot({ id: 'c', lat: 39.15, lng: 117.25, deletedAt: null }),
    ];
    const clusters = clusterSpots(spots, 3).filter((g) => g.kind === 'cluster');
    expect(clusters).toHaveLength(1);
    expect(clusters[0].spots).toHaveLength(3);
    expect(clusters[0].deletedCount).toBe(1);
  });

  it('高纬度按 cos(lat) 放宽经度网格：同样 2° 经度差，低纬分开、高纬合并', () => {
    const low = clusterSpots([spot({ lat: 0, lng: 116 }), spot({ lat: 0, lng: 118 })], 5);
    const high = clusterSpots([spot({ lat: 65, lng: 116 }), spot({ lat: 65, lng: 118 })], 5);
    expect(low.filter((g) => g.kind === 'cluster')).toHaveLength(0);
    expect(high.filter((g) => g.kind === 'cluster')).toHaveLength(1);
  });

  it('空列表返回空分组', () => {
    expect(clusterSpots([], 3)).toEqual([]);
  });

  it('网格尺寸随 zoom 每级减半', () => {
    expect(clusterCellSize(13)).toBeCloseTo(56.25 / 2 ** 13, 10);
    expect(clusterCellSize(4) / 2).toBeCloseTo(clusterCellSize(5), 10);
  });
});
