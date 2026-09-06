/**
 * 地图缩放感知的网格聚合（纯逻辑，DEVELOPMENT.md §7.9）——
 * 低缩放级别（< UNCLUSTER_ZOOM）把邻近机位按等度数网格合并成簇（渲染为数字圆盘），
 * 高缩放级别原样逐点返回 single，渲染行为与无聚合时一致。Vitest 覆盖。
 */
import type { SpotDTO } from './api';

/** zoom ≥ 该值时不聚合（与首屏 fitBounds 的 maxZoom 13 对齐，选中卡片 flyTo 15 也在其上） */
export const UNCLUSTER_ZOOM = 13;

/**
 * 网格边长（经度度数）：Web Mercator 下世界宽 256·2^zoom px 覆盖 360°，
 * 取 56.25 = 40·360/256，即约 40 屏幕像素一格（略小于 30px 圆盘 + 呼吸空间），随 zoom 每级减半。
 */
export const clusterCellSize = (zoom: number): number => 56.25 / 2 ** zoom;

export interface ClusterGroup {
  kind: 'cluster';
  /** 簇内平均坐标（质心），圆盘落点 */
  lat: number;
  lng: number;
  /** 簇内全部机位（点击圆盘 flyToBounds 展开用） */
  spots: SpotDTO[];
  /** 簇内已删除机位数：>0 且 < 总数时圆盘显示红角标，= 总数时整个圆盘变红 */
  deletedCount: number;
  /** 网格 key，作为 React 稳定 key */
  cellKey: string;
}

export interface SingleGroup {
  kind: 'single';
  spot: SpotDTO;
}

export type SpotGroup = ClusterGroup | SingleGroup;

/** 网格 key：纬度按 size 直除；经度除以 size/cos(lat) 修正高纬度收缩，让格子屏幕上近似正方形 */
const cellKeyOf = (lat: number, lng: number, size: number): string => {
  const lngSpan = size / Math.max(Math.cos((lat * Math.PI) / 180), 0.3);
  return `${Math.round(lat / size)}:${Math.round(lng / lngSpan)}`;
};

/**
 * 按当前缩放级别分组。同格多机位 → cluster（质心取平均）；落单 → single。
 * 仅覆盖中国及周边经度范围，不处理跨 180° 经线的质心跳变。
 */
export function clusterSpots(spots: SpotDTO[], zoom: number): SpotGroup[] {
  if (zoom >= UNCLUSTER_ZOOM) return spots.map((spot) => ({ kind: 'single' as const, spot }));
  const size = clusterCellSize(zoom);
  const buckets = new Map<string, SpotDTO[]>();
  for (const spot of spots) {
    const key = cellKeyOf(spot.lat, spot.lng, size);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(spot);
    else buckets.set(key, [spot]);
  }
  const groups: SpotGroup[] = [];
  for (const [cellKey, bucket] of buckets) {
    if (bucket.length === 1) {
      groups.push({ kind: 'single', spot: bucket[0] });
      continue;
    }
    let latSum = 0;
    let lngSum = 0;
    let deletedCount = 0;
    for (const s of bucket) {
      latSum += s.lat;
      lngSum += s.lng;
      if (s.deletedAt != null) deletedCount++;
    }
    groups.push({
      kind: 'cluster',
      cellKey,
      lat: latSum / bucket.length,
      lng: lngSum / bucket.length,
      spots: bucket,
      deletedCount,
    });
  }
  return groups;
}
