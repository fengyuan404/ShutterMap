import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Polygon, Polyline, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { SpotDTO } from '../../shared/api';
import { UNCLUSTER_ZOOM, clusterSpots } from '../../shared/cluster';
import type { SingleGroup } from '../../shared/cluster';
import { compassAngleFromVector, normalizeBearing } from '../../shared/compass';
import { fovConePoints, horizontalFovDeg } from '../../shared/fov';
import { haversineDistanceM, initialBearingDeg, projectPointOnRay } from '../../shared/geo';
import { destinationPoint } from '../../shared/sun';
import type { MapBounds } from '../lib/search';

export interface FlyTarget {
  lat: number;
  lng: number;
  zoom?: number;
  /** 变更序号：同坐标重复 flyTo 也能触发 */
  k: number;
}

/** 选中机位的日出/日落方位线（App 从选定日期的太阳信息派生） */
export interface SunLines {
  lat: number;
  lng: number;
  sunriseAzimuth: number;
  sunsetAzimuth: number;
}

/** 选中机位的 FOV 取景锥参数（App 从勾选焦段派生，§7.11；多方位每向一锥） */
export interface FovCone {
  lat: number;
  lng: number;
  /** 各拍摄朝向（0-359），每个朝向画一组锥 */
  headingsDeg: number[];
  /** 勾选的焦段（1-2 个，全画幅水平视场，各朝向统一生效） */
  focals: number[];
  /** 锥长（米，队列②：机位属性，已解析为有效值；固定不随地图缩放） */
  lengthM: number;
}

export type BaseLayer = 'standard' | 'satellite' | 'tianditu';

/** 卫星档影像源（§7.15）：esri=现行 World Imagery / tdt=天地图 img_w+cia_w
 *  （s2cloudless 无云镶嵌曾接入，2026-10-25 用户反馈 10m 分辨率不满足需求已移除） */
export type SatSource = 'esri' | 'tdt';

/**
 * 参考线工具状态（队列④，会话级不落库、零契约）：
 * pending=已放、待与下一点配对的点；pairs=已完成的线段（A→B，两端均可拖微调）；整个 prop 为 null=工具关闭。
 * 支持任意多条线：工具开启期间地图点击两两配对成线，连续绘制互不干扰。
 * exts（优化队列⑦）：两端各自的延伸线长度（米，null=无）——方向恒为「从该端背离另一端向外」，
 * 尾点坐标由几何派生（渲染期算）、不存坐标，主线端点一动即可保持长度重新投影。
 */
export interface RefLineExts {
  a: number | null;
  b: number | null;
}

export interface RefLinePair {
  a: { lat: number; lng: number };
  b: { lat: number; lng: number };
  exts: RefLineExts;
}

export interface RefLineState {
  pending: { lat: number; lng: number } | null;
  pairs: RefLinePair[];
}

/** 天地图瓦片模板（服务端 /api/config 下发，含 tk）；null = 未配置 Key，图层不可用 */
export interface TiandituLayers {
  vecUrl: string;
  cvaUrl: string;
  imgUrl: string;
  ciaUrl: string;
}

interface MapViewProps {
  spots: SpotDTO[];
  selectedId: string | null;
  placing: boolean;
  /** 移动模式：仅该机位可拖动；movingPos 为未落库的草稿坐标覆写 */
  movingId: string | null;
  movingPos: { lat: number; lng: number } | null;
  layer: BaseLayer;
  /** 卫星档影像源（§7.15）；'tdt' 未配置 Key 时渲染层回落 esri */
  satSource: SatSource;
  tianditu: TiandituLayers | null;
  flyTarget: FlyTarget | null;
  locating: boolean;
  trashMode: boolean;
  /** 刚恢复的机位 id：地图上以绿色虚线光环短暂高亮 */
  restoredIds: Set<string>;
  onSelect: (spot: SpotDTO) => void;
  onPick: (lat: number, lng: number) => void;
  onBackgroundClick: () => void;
  onMove: (id: string, lat: number, lng: number) => void;
  onLocate: () => void;
  /** 视野变化上报（moveend + 挂载一次）：供搜索做视野内查询/偏置 */
  onBoundsChange?: (bounds: MapBounds) => void;
  /** 低缩放级别聚合邻近机位（§7.9），默认开启 */
  cluster?: boolean;
  /** 区域名称标签开关（§7.16 拍板：默认关）：开 = 区域 marker 常显名称 pill */
  areaNames?: boolean;
  /** 搜索落点图钉：选中搜索结果后飞行的目标位置，短暂高亮（App 侧 10 秒自动清除） */
  searchPin?: { lat: number; lng: number } | null;
  /** 选中机位的日出/日落方位线；null = 不画 */
  sunLines?: SunLines | null;
  /** 选中机位的 FOV 取景锥；null = 不画 */
  fovCone?: FovCone | null;
  /** 参考线工具（队列④，会话级）：非 null=工具开启 */
  refLine?: RefLineState | null;
  /** 线段端点拖动落位（dragend 提交，index 为线段序号） */
  onRefLineEndpointMove?: (index: number, which: 'a' | 'b', lat: number, lng: number) => void;
  /** 待配对点拖动落位（dragend 提交） */
  onRefLinePendingMove?: (lat: number, lng: number) => void;
  /** 延伸线创建/移除切换（优化队列⑦：双击端点或尾点触发） */
  onRefLineExtToggle?: (index: number, which: 'a' | 'b') => void;
  /** 延伸尾点拖动落位（dragend 提交；null=拖回端点收回） */
  onRefLineExtMove?: (index: number, which: 'a' | 'b', lengthM: number | null) => void;
  /** 参考线工具开启期间的地图点击（落 pending 或完成一条线） */
  onRefLinePick?: (lat: number, lng: number) => void;
}

const DEFAULT_CENTER: [number, number] = [39.909, 116.397]; // 天安门附近，作为空库默认视野

/**
 * 机位标记：金色圆盘 + 朝向箭头；回收站机位为暗红圆盘 + 叉线；
 * 刚恢复的机位加绿色虚线光环；选中态加取景环。
 * 区域标记（§7.16，用户拍板：圆形 + 双峰剪影）：青绿圆盘 + 墨黑双峰剪影（区域无朝向不需要方向层），
 * showName 时在盘下方挂名称 pill（规划职责——全国视野认得出哪个点是哪）；空名/回收站态不显示。
 */
const AREA_PEAKS_PATH = 'M3 21.5 L10.8 12 L15.4 18 L20.5 8.5 L27 21.5 Z';

function spotIcon(spot: SpotDTO, selected: boolean, restored: boolean, showName: boolean): L.DivIcon {
  const deleted = spot.deletedAt != null;
  const isArea = spot.kind === 'area';
  // 探索机位（§7.17，用户拍板：仅改颜色不加虚线）：紫罗兰圆盘与机位金色/区域青绿区分。
  // 已删除（回收站）仍走暗红 X 盘，探索色只在正常态生效。
  const isExplore = spot.isExplore;
  // 多方位图标（优化队列⑤ v3 · 方案 A「表盘刻度」，2026-10-21 用户拍板；同日反馈迭代）：
  // 方向层用整盘 30px（1 单位 = 1px）——主箭头（录入顺序第一个）保持旧版 8.1px 原尺寸（用户不要放大），
  // 其余朝向为贴盘沿的墨黑圆头刻度（r 8.8–12.4px、2.6px 宽、不降透明度）。
  // 旧版方向层只有 15px（24 viewBox），刻度距圆心仅 1.75–4.63px，8 向必然连成一点。
  const arrows = (fill: string) =>
    spot.directionsDeg
      .map((d, i) =>
        i === 0
          ? `<g transform="translate(15 15) rotate(${d})"><path d="M0 -4.7 L3.5 3.44 L0 1.31 L-3.5 3.44 Z" fill="${fill}"/></g>`
          : `<g transform="translate(15 15) rotate(${d})"><path d="M0 -12.4 V-8.8" fill="none" stroke="${fill}" stroke-width="2.6" stroke-linecap="round"/></g>`,
      )
      .join('');
  const inner = deleted
    ? `<svg viewBox="0 0 24 24"><path d="M8 8l8 8M16 8l-8 8" stroke="#fecaca" stroke-width="2.4" stroke-linecap="round"/></svg>`
    : isArea
      ? `<svg viewBox="0 0 30 30"><path d="${AREA_PEAKS_PATH}" fill="#0c0a09"/></svg>`
      : spot.directionsDeg.length > 0
        ? `<svg viewBox="0 0 30 30" class="spot-marker__dirs">${arrows('#0c0a09')}</svg>`
        : `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.6" fill="#0c0a09"/></svg>`;
  return L.divIcon({
    className: `spot-marker${isArea ? ' is-area' : ''}${isExplore ? ' is-explore' : ''}${deleted ? ' is-deleted' : ''}${restored ? ' is-restored' : ''}${selected ? ' is-selected' : ''}`,
    html: `<span class="spot-marker__disc">${inner}</span><span class="spot-marker__ring"></span>${
      restored ? '<span class="spot-marker__badge">已恢复</span>' : ''
    }${showName && !deleted && isArea && spot.name ? `<span class="spot-marker__name">${escapeHtml(spot.name)}</span>` : ''}`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

/** marker html 内嵌文本的 HTML 转义（区域名称进 divIcon html） */
const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 聚合圆盘：金色数字盘；整簇已删除变红；金红混合加右上红角标（回收站双显） */
function clusterIcon(count: number, deletedCount: number): L.DivIcon {
  const allDeleted = deletedCount === count;
  const mixed = deletedCount > 0 && !allDeleted;
  return L.divIcon({
    className: `spot-cluster${allDeleted ? ' is-deleted' : ''}${mixed ? ' is-mixed' : ''}`,
    html: `<span class="spot-cluster__disc">${count > 99 ? '99+' : count}</span>${
      mixed ? `<span class="spot-cluster__badge">${deletedCount}</span>` : ''
    }`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });
}

/** 搜索落点图钉：金色小点 + 脉冲光环，样式与机位圆盘明显区分（不误认成已有机位） */
const searchPinIcon: L.DivIcon = L.divIcon({
  className: 'search-pin',
  html: '<span class="search-pin__ring"></span><span class="search-pin__dot"></span>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

/** 取点模式（新建放置 / 更改位置）点击取点；参考线工具开启期间点击均归参考线（两两配对成线）；否则点击空白取消选中 */
function MapClickLayer({
  picking,
  refLinePicking,
  onPick,
  onRefLinePick,
  onBackgroundClick,
}: {
  picking: boolean;
  refLinePicking: boolean;
  onPick: (lat: number, lng: number) => void;
  onRefLinePick: (lat: number, lng: number) => void;
  onBackgroundClick: () => void;
}) {
  useMapEvents({
    click(e) {
      if (picking) onPick(e.latlng.lat, e.latlng.lng);
      else if (refLinePicking) onRefLinePick(e.latlng.lat, e.latlng.lng);
      else onBackgroundClick();
    },
  });
  return null;
}

/** 视野上报：moveend/zoomend 时触发，挂载即报一次（供搜索做视野内查询/偏置） */
function MapBoundsReporter({ onBoundsChange }: { onBoundsChange: (b: MapBounds) => void }) {
  const map = useMap();
  const report = () => {
    const b = map.getBounds();
    onBoundsChange({
      bbox: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
      zoom: map.getZoom(),
    });
  };
  useMapEvents({ moveend: report, zoomend: report });
  useEffect(() => {
    report();
    // 仅需挂载时上报一次初始视野
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);
  return null;
}

/**
 * 容器光标状态类：react-leaflet v4 的 MapContainer props 挂载后不可变（官方明示），
 * className 模板里的 placing/moving/refline 动态类永远不会生效——改由此组件按状态直改容器 class。
 */
function ContainerCursorClass({
  placing,
  moving,
  refline,
}: {
  placing: boolean;
  moving: boolean;
  refline: boolean;
}) {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    el.classList.toggle('placing', placing);
    el.classList.toggle('moving', moving);
    el.classList.toggle('refline', refline);
  }, [map, placing, moving, refline]);
  return null;
}

function FlyTo({ target }: { target: FlyTarget | null }) {
  const map = useMap();
  const lastK = useRef(0);
  useEffect(() => {
    if (!target || target.k === lastK.current) return;
    lastK.current = target.k;
    map.flyTo([target.lat, target.lng], target.zoom ?? Math.max(map.getZoom(), 15), {
      duration: 0.8,
    });
  }, [target, map]);
  return null;
}

/** 首次拿到数据时，把视野适配到所有机位 */
function FitSpotsOnce({ spots }: { spots: SpotDTO[] }) {
  const map = useMap();
  const did = useRef(false);
  useEffect(() => {
    if (did.current || spots.length === 0) return;
    did.current = true;
    map.fitBounds(L.latLngBounds(spots.map((s) => [s.lat, s.lng] as [number, number])), {
      padding: [80, 80],
      maxZoom: 13,
    });
  }, [spots, map]);
  return null;
}

/** 地图内浮动控件：定位 + 缩放（左下竖排）；回收站模式下不提供定位建点 */
function MapControls({
  onLocate,
  locating,
  showLocate,
}: {
  onLocate: () => void;
  locating: boolean;
  showLocate: boolean;
}) {
  const map = useMap();
  const cls =
    'grid h-9 w-9 place-items-center rounded-lg border border-line bg-panel/90 text-chalk shadow-lg shadow-black/30 backdrop-blur transition-colors hover:text-gold';
  return (
    <div className="absolute bottom-24 left-3 z-[800] flex flex-col gap-1.5 md:bottom-28 md:left-4">
      {showLocate && (
        <button
          type="button"
          onClick={onLocate}
          aria-label="标记我所在位置"
          title="标记我所在位置"
          className={cls}
        >
          {locating ? (
            <span className="h-3.5 w-3.5 animate-spin rounded-full border border-line border-t-gold" />
          ) : (
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 2v3M12 19v3M2 12h3M19 12h3" strokeLinecap="round" />
              <circle cx="12" cy="12" r="8" />
            </svg>
          )}
        </button>
      )}
      <button type="button" onClick={() => map.zoomIn()} aria-label="放大" className={`${cls} font-mono`}>
        +
      </button>
      <button type="button" onClick={() => map.zoomOut()} aria-label="缩小" className={`${cls} font-mono`}>
        −
      </button>
    </div>
  );
}

/**
 * 机位标记层（MapContainer 内，持地图实例）：
 * 低缩放级别把邻近机位聚合为数字圆盘（点击飞近展开），高缩放级别逐点渲染。
 * 选中 / 移动中 / 刚恢复的机位强制独立，不参与聚合。
 * 区域标记（§7.16 拍板：v1 不参与聚合，留后路）：数据在入口处按 kind 分流——
 * 机位数组走 clusterSpots 聚合路径一字不动；区域数组走独立 marker 列表（任何缩放级别逐点渲染，
 * 永不进聚合输入）。后路 = 将来把 areaSpots 喂给 clusterSpots（输入本就是 Spot[]，零改造）单独画簇即可。
 */
function SpotLayer({
  spots,
  selectedId,
  movingId,
  movingPos,
  restoredIds,
  cluster,
  areaNames,
  onSelect,
  onMove,
}: Pick<
  MapViewProps,
  'spots' | 'selectedId' | 'movingId' | 'movingPos' | 'restoredIds' | 'onSelect' | 'onMove'
> & { cluster: boolean; areaNames: boolean }) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({
    zoomend: () => setZoom(map.getZoom()),
  });

  const clustering = cluster && zoom < UNCLUSTER_ZOOM;
  const soloIds = useMemo(() => {
    const ids = new Set<string>();
    if (selectedId != null) ids.add(selectedId);
    if (movingId != null) ids.add(movingId);
    restoredIds.forEach((id) => ids.add(id));
    return ids;
  }, [selectedId, movingId, restoredIds]);

  /** 单点 marker 渲染（机位与区域共用；选中/移动/恢复高亮对两种 kind 一致生效） */
  const renderSingle = (s: SpotDTO) => {
    const pos =
      movingId === s.id && movingPos
        ? ([movingPos.lat, movingPos.lng] as [number, number])
        : ([s.lat, s.lng] as [number, number]);
    return (
      <Marker
        key={s.id}
        position={pos}
        icon={spotIcon(s, s.id === selectedId, restoredIds.has(s.id), areaNames)}
        zIndexOffset={restoredIds.has(s.id) ? 1000 : 0}
        draggable={s.id === movingId}
        eventHandlers={{
          click: () => onSelect(s),
          dragend: (e) => {
            const p = (e.target as L.Marker).getLatLng();
            onMove(s.id, p.lat, p.lng);
          },
        }}
      />
    );
  };

  // 区域分流：不进聚合输入，独立逐点渲染（将来聚合 = 喂给 clusterSpots，见组件头注释）
  const areaSpots = useMemo(() => spots.filter((s) => s.kind === 'area'), [spots]);
  const spotSpots = useMemo(() => spots.filter((s) => s.kind !== 'area'), [spots]);

  const groups = useMemo(() => {
    if (!clustering) return spotSpots.map((spot) => ({ kind: 'single' as const, spot }));
    const solo: SingleGroup[] = [];
    const rest: SpotDTO[] = [];
    for (const s of spotSpots) {
      if (soloIds.has(s.id)) solo.push({ kind: 'single', spot: s });
      else rest.push(s);
    }
    return [...solo, ...clusterSpots(rest, zoom)];
  }, [spotSpots, clustering, zoom, soloIds]);

  return (
    <>
      {areaSpots.map(renderSingle)}
      {groups.map((g) =>
        g.kind === 'single' ? (
          renderSingle(g.spot)
        ) : (
          <Marker
            key={`cluster:${g.cellKey}`}
            position={[g.lat, g.lng]}
            icon={clusterIcon(g.spots.length, g.deletedCount)}
            eventHandlers={{
              click: () => {
                map.flyToBounds(
                  L.latLngBounds(g.spots.map((s) => [s.lat, s.lng] as [number, number])),
                  { padding: [60, 60], maxZoom: 18 },
                );
              },
            }}
          />
        ),
      )}
    </>
  );
}

/** 视野对角线长度（米）：太阳线/FOV 锥等地图标注的屏幕自适应基准 */
const viewDiagonalM = (map: L.Map): number =>
  map.getBounds().getNorthWest().distanceTo(map.getBounds().getSouthEast());

/** 太阳方位线长度：视野对角线的 30%，下限 1km（放大到街区级线仍可辨） */
const sunLineLengthM = (map: L.Map): number => Math.max(1000, viewDiagonalM(map) * 0.3);

/**
 * 太阳方位线：选中机位的日出/日落方向虚线（颜色与详情光线区图例一致：日出亮金/日落暗金）。
 * 线长随视野自适应；interactive=false 不挡点击，overlayPane 天然在 marker 之下。
 */
function SunLayer({ lines }: { lines: SunLines }) {
  const map = useMap();
  const [lenM, setLenM] = useState(() => sunLineLengthM(map));
  useMapEvents({
    moveend: () => setLenM(sunLineLengthM(map)),
    zoomend: () => setLenM(sunLineLengthM(map)),
  });
  const to = (azimuth: number): [number, number] =>
    destinationPoint(lines.lat, lines.lng, azimuth, lenM);
  return (
    <>
      <Polyline
        positions={[[lines.lat, lines.lng], to(lines.sunriseAzimuth)]}
        pathOptions={{ color: '#f5b32b', weight: 2, opacity: 0.9, dashArray: '6 8' }}
        interactive={false}
      />
      <Polyline
        positions={[[lines.lat, lines.lng], to(lines.sunsetAzimuth)]}
        pathOptions={{ color: '#b07d14', weight: 2, opacity: 0.9, dashArray: '6 8' }}
        interactive={false}
      />
    </>
  );
}

/**
 * FOV 取景锥层：选中机位按勾选焦段画全画幅水平视场扇形（§7.11）。
 * 多方位（队列①）：每个朝向一组锥，焦段勾选对各朝向统一生效。
 * 锥长（队列②）：机位属性 fovLengthM（默认 500m），固定不随地图缩放（取代旧「随视野自适应」）。
 * 双焦段时嵌套区分：广角端虚线浅填充、长焦端实线深填充（重叠区自然加深）；定焦/单值折中。
 * interactive=false 不挡点击，overlayPane 天然在 marker 之下。
 */
function FovLayer({ cone }: { cone: FovCone }) {
  const focals = [...cone.focals].sort((a, b) => a - b);
  return (
    <>
      {cone.headingsDeg.flatMap((heading) =>
        focals.map((focal) => {
          const widest = focals.length > 1 && focal === focals[0];
          return (
            <Polygon
              key={`${heading}:${focal}`}
              positions={fovConePoints(
                cone.lat,
                cone.lng,
                heading,
                horizontalFovDeg(focal),
                cone.lengthM,
              )}
              pathOptions={{
                color: '#f5b32b',
                weight: 1.5,
                opacity: 0.9,
                fillOpacity: widest ? 0.1 : focals.length > 1 ? 0.2 : 0.16,
                dashArray: widest ? '5 6' : undefined,
              }}
              interactive={false}
            />
          );
        }),
      )}
    </>
  );
}

/** 参考线端点：红色圆点；外层 22px 热区保证好抓，内层 14px 实心点（CSS） */
const refEndpointIcon: L.DivIcon = L.divIcon({
  className: 'refline-endpoint',
  html: '<span></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

/** 延伸线尾点：空心红环小点（与实心端点区分，延伸语义）；外层 22px 热区（CSS） */
const refExtTailIcon: L.DivIcon = L.divIcon({
  className: 'refline-ext-tail',
  html: '<span></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

/** 参考线中点徽标（v1 有、v2 按当时反馈移除，2026-10-25 应需求恢复并升级为「度数 · 线长」；
 *  同日再迭代：删箭头、pill 贴线旁放置）：
 *  墨黑底 pill + 度数与线长文本。结构固定、类名锚定——
 *  拖动中由 refreshBadge 直接改 transform/textContent，不重建 DOM（零闪烁零重建） */
const refBadgeIcon: L.DivIcon = L.divIcon({
  className: 'refline-badge-wrap',
  html: '<span class="refline-badge"></span>',
  iconSize: [0, 0],
  iconAnchor: [0, 0],
});

/** 线长展示：<1km 取整米，≥1km 一位小数公里 */
const formatRefLengthM = (m: number): string =>
  m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)}km`;

/** 中点徽标屏长自适应（2026-10-25 用户拍板「先缩小再隐藏」）：
 *  scale = clamp(linePx / (pillWidth + BADGE_FIT_SLACK_PX), BADGE_MIN_SCALE, 1)；
 *  线屏长 < BADGE_MIN_SCALE×pillWidth + BADGE_FIT_SLACK_PX（连下限缩放都放不下）→ 整枚隐藏 */
const BADGE_MIN_SCALE = 0.55;
const BADGE_FIT_SLACK_PX = 16;
/** pill 贴线偏移的间隙（px，v3.4：pill 底边与线的净距） */
const BADGE_OFFSET_GAP_PX = 6;

/** 延伸线最短保留长度（米）：尾点拖回比这更短视为收回（App 建延伸默认值也用它兜底） */
export const MIN_EXT_LENGTH_M = 10;

/**
 * 参考线层（队列④ v3 + 优化队列⑦ 延伸线）：任意多条红色实线 + 可拖端点 + 待配对点 + 延伸线。
 * **端点为纯 Leaflet 命令式管理（脱离 React）**——v1/v2 用 react-leaflet `<Marker>` 渲染端点，
 * 每次 drag 触发重渲染都会让位置 prop 数组身份变化 → setLatLng(旧值) 把图标往回拽，「非常不跟手」的根因。
 * v3：拖动全程零 React 参与（drag 里直接 polyline.setLatLngs 跟手），React 仅在 props 变化后做幂等同步
 * （增删线/端点、dragend 提交后的 setLatLng 与拖动终态一致，无视觉跳变）。
 * v3.1（队列⑦）：延伸线并入同一命令式 store——尾点拖动在 drag 内做射线投影约束（只能改长度、不能改方向），
 * 主线端点拖动时延伸线起点/方向实时跟随、尾点保持长度重新投影（拍板）；「结束参考线」清场连延伸线一并回收。
 * v3.2（2026-10-25 用户需求，恢复 v1 曾有的角度展示并升级）：每条线一枚中点徽标（A→B 罗盘方位角 + 线长），
 * 全部由几何派生零独立状态，端点拖动中实时跟随；徽标非交互（interactive=false）不挡地图点击。
 * v3.3（同日迭代）：徽标姿态沿屏——旋转贴线（屏幕角，Leaflet 折线是投影平面直线；西半圈翻转保文字可读）
 * + 屏长自适应（线变短先等比缩小到 0.55×、再短整枚隐藏）；地图缩放不经过 React，
 * 补挂 zoomend/moveend 对全部徽标重算（moveend 覆盖平移边缘态）。
 * v3.5（同日再迭代，用户明确「和参考线水平」= **pill 与参考线平行**）：恢复 v3.3 的旋转贴线 + 法向偏出
 * （平行贴在线旁、沿线居中、不压线），保留 v3.4 的删箭头（纯文本）。历史教训：v3.3 实现已满足该诉求，
 * 但用户端 SW 旧 bundle 未换新导致误判，错误改成水平 pill（v3.4）后再被纠正回来。
 */
function RefLineLayer({
  line,
  onEndpointMove,
  onPendingMove,
  onExtToggle,
  onExtMove,
}: {
  line: RefLineState;
  onEndpointMove?: (index: number, which: 'a' | 'b', lat: number, lng: number) => void;
  onPendingMove?: (lat: number, lng: number) => void;
  onExtToggle?: (index: number, which: 'a' | 'b') => void;
  onExtMove?: (index: number, which: 'a' | 'b', lengthM: number | null) => void;
}) {
  const map = useMap();
  const storeRef = useRef<{
    polylines: L.Polyline[];
    endpoints: Array<{ a: L.Marker; b: L.Marker }>;
    extLines: L.Polyline[];
    extTails: Array<{ a: L.Marker | null; b: L.Marker | null }>;
    badges: L.Marker[];
    pending: L.Marker | null;
  }>({
    polylines: [],
    endpoints: [],
    extLines: [],
    extTails: [],
    badges: [],
    pending: null,
  });
  /** 最新 props 镜像：命令式 drag 处理器创建一次长期存活，读它防闭包过期（如拖动中读延伸长度） */
  const lineRef = useRef(line);

  /** 图标 DOM 级 click 抑制（`addTo` 后 `_icon` 同步存在；挂一次，防拖拽松手误放点） */
  const attachClickSuppress = (m: L.Marker) => {
    const icon = (m as unknown as { _icon?: HTMLElement })._icon;
    if (!icon) return;
    const el = icon as HTMLElement & { __smClickSuppressed?: boolean };
    el.__smClickSuppressed = true;
    el.addEventListener('click', (e) => e.stopPropagation());
  };

  /** 从命令式 polyline 读第 idx 条线两端当前坐标（拖动中也是实时值） */
  const pairCoords = (idx: number): { a: L.LatLng; b: L.LatLng } | null => {
    const ll = storeRef.current.polylines[idx]?.getLatLngs() as L.LatLng[] | undefined;
    if (!ll || ll.length < 2) return null;
    return { a: ll[0], b: ll[1] };
  };

  /** 延伸线方向 = 从另一端指向该端（背离），返回按 lengthM 外推的尾点坐标 */
  const extTail = (idx: number, which: 'a' | 'b', lengthM: number): [number, number] | null => {
    const c = pairCoords(idx);
    if (!c) return null;
    const origin = which === 'a' ? c.a : c.b;
    const other = which === 'a' ? c.b : c.a;
    const bearing = initialBearingDeg(other.lat, other.lng, origin.lat, origin.lng);
    return destinationPoint(origin.lat, origin.lng, bearing, lengthM);
  };

  /** 按当前几何与 lineRef 中的延伸长度重刷延伸线与尾点（主线端点拖动中实时调用） */
  const refreshExtGeometry = (idx: number) => {
    const pair = lineRef.current.pairs[idx];
    const store = storeRef.current;
    const c = pair ? pairCoords(idx) : null;
    if (!pair || !c) return;
    const segments: Array<Array<[number, number]>> = [];
    (['a', 'b'] as const).forEach((side) => {
      const len = pair.exts[side];
      if (len == null) return;
      const tail = extTail(idx, side, len);
      if (!tail) return;
      const origin = side === 'a' ? c.a : c.b;
      store.extTails[idx]?.[side]?.setLatLng(tail);
      segments.push([[origin.lat, origin.lng], tail]);
    });
    store.extLines[idx]?.setLatLngs(segments);
  };

  /** 中点徽标刷新（v3.5 最终形态：pill **与参考线平行**、贴线旁、沿线居中；屏长自适应保留）：
   *  数值 = 大地测量（initialBearingDeg / haversineDistanceM）；姿态 = 屏幕几何——
   *  平行旋转角 = screenAngle−90（CSS rotate 基线「水平向右」与罗盘基线「正北」差 90°，
   *  直接 rotate(screenAngle) 会垂直于线——v3.3 数值断言同义反复掩盖了它，截图目检才实锤），
   *  归入 (−90,90] 保文字不倒立；
   *  位置 = 线中点沿「垂直于线」的法向偏出（半高×scale + 间隙）——pill 平行贴在线旁、
   *  沿线方向仍居中、不遮挡线本体（法向统一屏幕朝上一侧，垂直线统一朝左）；
   *  屏长自适应：线比徽标短先等比缩小（下限 BADGE_MIN_SCALE），连下限都放不下整枚隐藏；
   *  直接改 icon 内部节点（不 setIcon 重建），端点拖动与 zoomend/moveend 均实时调用 */
  const refreshBadge = (idx: number) => {
    const badge = storeRef.current.badges[idx];
    const c = pairCoords(idx);
    if (!badge || !c) return;
    const bearing = normalizeBearing(initialBearingDeg(c.a.lat, c.a.lng, c.b.lat, c.b.lng));
    const dist = haversineDistanceM(c.a.lat, c.a.lng, c.b.lat, c.b.lng);
    const icon = (badge as unknown as { _icon?: HTMLElement })._icon;
    if (!icon) return;
    const pill = icon.querySelector<HTMLElement>('.refline-badge');
    if (!pill) return;
    pill.textContent = `${bearing}° · ${formatRefLengthM(dist)}`;
    // 屏长自适应：visibility 不影响布局宽度，offsetWidth 随时可测（display:none 会测到 0）
    const aPt = map.latLngToContainerPoint(c.a);
    const bPt = map.latLngToContainerPoint(c.b);
    const screenAngle = compassAngleFromVector(bPt.x - aPt.x, bPt.y - aPt.y);
    // pill 长轴与线平行：CSS rotate 基线是「水平向右」，罗盘角基线是「正北」——
    // rotate 必须为 screenAngle−90 才平行（此前直接 rotate(screenAngle) 实际与线垂直 90° 的根因）；
    // 再归入 (−90,90]（轴线等价 ±180°）保文字不倒立
    let pillAngle = screenAngle - 90;
    if (pillAngle > 90) pillAngle -= 180;
    if (pillAngle <= -90) pillAngle += 180;
    const linePx = aPt.distanceTo(bPt);
    const pillW = pill.offsetWidth;
    const tooShort = linePx < BADGE_MIN_SCALE * pillW + BADGE_FIT_SLACK_PX;
    pill.style.visibility = tooShort ? 'hidden' : '';
    if (tooShort) return;
    const scale = Math.min(1, Math.max(BADGE_MIN_SCALE, linePx / (pillW + BADGE_FIT_SLACK_PX)));
    pill.style.transform = `translate(-50%,-50%) rotate(${pillAngle}deg) scale(${scale})`;
    // 位置：线中点 + 垂直法向偏移（半高×scale + 间隙），pill 平行贴线、不压线
    const dx = bPt.x - aPt.x;
    const dy = bPt.y - aPt.y;
    const len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len;
    let ny = dx / len;
    if (ny > 0 || (ny === 0 && nx > 0)) {
      nx = -nx;
      ny = -ny;
    }
    const offsetPx = (pill.offsetHeight / 2) * scale + BADGE_OFFSET_GAP_PX;
    const pos = map.containerPointToLatLng([
      (aPt.x + bPt.x) / 2 + nx * offsetPx,
      (aPt.y + bPt.y) / 2 + ny * offsetPx,
    ]);
    badge.setLatLng(pos);
  };

  /** 创建延伸尾点（可拖、约束在射线上；双击收回） */
  const createExtTail = (idx: number, which: 'a' | 'b'): L.Marker => {
    const m = L.marker([0, 0], {
      icon: refExtTailIcon,
      draggable: true,
      zIndexOffset: 1400,
      bubblingMouseEvents: false,
      title: '延伸尾点：沿射线拖动改延伸长度，拖回端点即收回（双击收回）',
    }).addTo(map);
    m.on('drag', (e) => {
      // 拖动中零 React：指针位置投影到射线（clamp ≥0）→ 尾点吸附回射线
      const c = pairCoords(idx);
      if (!c) return;
      const origin = which === 'a' ? c.a : c.b;
      const other = which === 'a' ? c.b : c.a;
      const bearing = initialBearingDeg(other.lat, other.lng, origin.lat, origin.lng);
      const p = (e.target as L.Marker).getLatLng();
      const dist = projectPointOnRay(origin.lat, origin.lng, bearing, p.lat, p.lng);
      const tail = destinationPoint(origin.lat, origin.lng, bearing, dist);
      (e.target as L.Marker).setLatLng(tail);
      storeRef.current.extLines[idx]?.setLatLngs([[origin.lat, origin.lng], tail]);
    });
    m.on('dragend', (e) => {
      const c = pairCoords(idx);
      if (!c) return;
      const origin = which === 'a' ? c.a : c.b;
      const other = which === 'a' ? c.b : c.a;
      const bearing = initialBearingDeg(other.lat, other.lng, origin.lat, origin.lng);
      const p = (e.target as L.Marker).getLatLng();
      const dist = projectPointOnRay(origin.lat, origin.lng, bearing, p.lat, p.lng);
      onExtMove?.(idx, which, dist < MIN_EXT_LENGTH_M ? null : Math.round(dist));
    });
    m.on('dblclick', () => onExtToggle?.(idx, which));
    attachClickSuppress(m);
    return m;
  };

  // 每次渲染后幂等同步：React 状态 → 命令式图层（数量对齐 + 坐标更新）
  useEffect(() => {
    const store = storeRef.current;
    lineRef.current = line;

    // —— 红色实线：数量对齐，坐标全量刷新 ——
    while (store.polylines.length < line.pairs.length) {
      store.polylines.push(
        L.polyline([], { color: '#ef4444', weight: 2.5, opacity: 0.9, interactive: false }).addTo(map),
      );
    }
    while (store.polylines.length > line.pairs.length) {
      store.polylines.pop()?.remove();
    }

    // —— 中点徽标 marker：数量对齐（非交互不挡点击；内容与位置由 refreshBadge 统一刷）——
    while (store.badges.length < line.pairs.length) {
      store.badges.push(
        L.marker([0, 0], {
          icon: refBadgeIcon,
          interactive: false,
          keyboard: false,
          zIndexOffset: 1400,
        }).addTo(map),
      );
    }
    while (store.badges.length > line.pairs.length) store.badges.pop()?.remove();

    // —— 延伸线 polyline（每线一条 polyline 载两段延伸）与尾点 marker：数量对齐 ——
    while (store.extLines.length < line.pairs.length) {
      store.extLines.push(
        L.polyline([], {
          color: '#ef4444',
          weight: 2.5,
          opacity: 0.9,
          dashArray: '7 7',
          interactive: false,
        }).addTo(map),
      );
    }
    while (store.extLines.length > line.pairs.length) store.extLines.pop()?.remove();
    while (store.extTails.length < line.pairs.length) store.extTails.push({ a: null, b: null });
    while (store.extTails.length > line.pairs.length) {
      const t = store.extTails.pop();
      t?.a?.remove();
      t?.b?.remove();
    }

    // —— 端点 marker：数量对齐（新建即挂 DOM click 抑制，防拖拽松手误放点；双击沿该端延伸/收回）——
    while (store.endpoints.length < line.pairs.length) {
      const idx = store.endpoints.length;
      const create = (which: 'a' | 'b'): L.Marker => {
        const m = L.marker([0, 0], {
          icon: refEndpointIcon,
          draggable: true,
          zIndexOffset: 1500,
          bubblingMouseEvents: false, // 双击端点时不触发地图双击缩放
          title: '端点：拖动微调；双击沿此端延伸/收回',
        }).addTo(map);
        m.on('drag', (e) => {
          // 拖动中只推所在线段（直接 setLatLngs，零 React 参与 → 完全跟手）
          const ll = (e.target as L.Marker).getLatLng();
          const latlngs = store.polylines[idx]?.getLatLngs() as L.LatLngExpression[];
          if (latlngs) {
            latlngs[which === 'a' ? 0 : 1] = [ll.lat, ll.lng];
            store.polylines[idx]?.setLatLngs(latlngs);
          }
          // 该端与另一端的延伸线实时跟随（尾点保持长度重新投影 —— 拍板）
          refreshExtGeometry(idx);
          // 中点徽标实时跟随（方位角/线长/位置全部由拖动后的几何派生）
          refreshBadge(idx);
        });
        m.on('dragend', (e) => {
          const ll = (e.target as L.Marker).getLatLng();
          onEndpointMove?.(idx, which, ll.lat, ll.lng);
        });
        m.on('dblclick', () => onExtToggle?.(idx, which));
        attachClickSuppress(m);
        return m;
      };
      store.endpoints.push({ a: create('a'), b: create('b') });
    }
    while (store.endpoints.length > line.pairs.length) {
      const e = store.endpoints.pop();
      e?.a.remove();
      e?.b.remove();
    }
    line.pairs.forEach((p, i) => {
      // 线坐标也必须从 props 刷新：新建的 polyline 是空的，漏刷 = 线永远不可见（2026-10-15 走查翻车）
      store.polylines[i]?.setLatLngs([
        [p.a.lat, p.a.lng],
        [p.b.lat, p.b.lng],
      ]);
      store.endpoints[i]?.a.setLatLng([p.a.lat, p.a.lng]);
      store.endpoints[i]?.b.setLatLng([p.b.lat, p.b.lng]);
      refreshBadge(i);
      // 延伸线：尾点按需增删 + 坐标全量刷新（命令式同步必须覆盖全部几何 —— v3 教训）
      const holder = store.extTails[i];
      const segments: Array<Array<[number, number]>> = [];
      (['a', 'b'] as const).forEach((side) => {
        const len = p.exts[side];
        if (len == null) {
          holder[side]?.remove();
          holder[side] = null;
          return;
        }
        if (!holder[side]) holder[side] = createExtTail(i, side);
        const tail = extTail(i, side, len);
        if (!tail) return;
        holder[side]?.setLatLng(tail);
        const origin = side === 'a' ? p.a : p.b;
        segments.push([[origin.lat, origin.lng], tail]);
      });
      store.extLines[i]?.setLatLngs(segments);
    });

    // —— 待配对点：增删 + 坐标跟随 ——
    if (line.pending && !store.pending) {
      const m = L.marker([line.pending.lat, line.pending.lng], {
        icon: refEndpointIcon,
        draggable: true,
        zIndexOffset: 1500,
        title: '待配对点：拖动微调，或点击地图放下一点完成连线',
      }).addTo(map);
      m.on('dragend', (e) => {
        const ll = (e.target as L.Marker).getLatLng();
        onPendingMove?.(ll.lat, ll.lng);
      });
      const icon = (m as unknown as { _icon?: HTMLElement })._icon;
      if (icon) {
        const el = icon as HTMLElement & { __smClickSuppressed?: boolean };
        el.__smClickSuppressed = true;
        el.addEventListener('click', (e) => e.stopPropagation());
      }
      store.pending = m;
    } else if (!line.pending && store.pending) {
      store.pending.remove();
      store.pending = null;
    } else if (line.pending && store.pending) {
      store.pending.setLatLng([line.pending.lat, line.pending.lng]);
    }
  });

  // 地图缩放/平移不经过 React：zoomend 后线屏长变了，徽标的缩小/隐藏需重算
  // （moveend 覆盖平移等边缘态；与 Leaflet marker 图标 zoomend 才重排的行为一致）
  useEffect(() => {
    const refresh = () => {
      for (let i = 0; i < lineRef.current.pairs.length; i++) refreshBadge(i);
    };
    map.on('zoomend moveend', refresh);
    return () => {
      map.off('zoomend moveend', refresh);
    };
  }, [map]);

  // 卸载清理
  useEffect(
    () => () => {
      const store = storeRef.current;
      store.polylines.forEach((p) => p.remove());
      store.endpoints.forEach((e) => {
        e.a.remove();
        e.b.remove();
      });
      store.extLines.forEach((p) => p.remove());
      store.extTails.forEach((t) => {
        t.a?.remove();
        t.b?.remove();
      });
      store.badges.forEach((m) => m.remove());
      store.pending?.remove();
      storeRef.current = {
        polylines: [],
        endpoints: [],
        extLines: [],
        extTails: [],
        badges: [],
        pending: null,
      };
    },
    [map],
  );

  return null;
}

export default function MapView({
  spots,
  selectedId,
  placing,
  movingId,
  movingPos,
  layer,
  satSource,
  tianditu,
  flyTarget,
  locating,
  trashMode,
  restoredIds,
  onSelect,
  onPick,
  onBackgroundClick,
  onMove,
  onLocate,
  onBoundsChange,
  cluster = true,
  areaNames = false,
  searchPin,
  sunLines,
  fovCone,
  refLine,
  onRefLineEndpointMove,
  onRefLinePendingMove,
  onRefLineExtToggle,
  onRefLineExtMove,
  onRefLinePick,
}: MapViewProps) {
  const moving = movingId != null;
  return (
    <MapContainer
      center={DEFAULT_CENTER}
      zoom={11}
      zoomControl={false}
      attributionControl
      className={`h-full w-full${placing ? ' placing' : ''}${moving ? ' moving' : ''}${refLine ? ' refline' : ''}`}
    >
      {/* 各 TileLayer 显式 key：切换必须卸载重挂。同位置 TileLayer 若复用实例走 setUrl 补丁更新，
          会导致 attribution 残留与瓦片淡入竞态（2026-09 踩坑，见 AGENTS.md）。
          卫星档内影像源切换（§7.15）同理：esri/tdt 双层各为一组、key 互不相同；
          tdt 未配置 Key 时回落 esri（兜底，App 侧另有 clamp）。 */}
      {layer === 'standard' ? (
        <TileLayer
          key="osm"
          className="tile-dim"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 贡献者'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />
      ) : layer === 'satellite' ? (
        satSource === 'tdt' && tianditu?.imgUrl && tianditu?.ciaUrl ? (
          // 天地图影像：img_w 影像底图 + cia_w 影像注记双层；不套 tile-tdt 定向滤镜（那是矢量路网压紫配方）
          <>
            <TileLayer
              key="tdt-img"
              className="tile-sat"
              attribution='&copy; <a href="https://www.tianditu.gov.cn/">天地图</a>'
              url={tianditu.imgUrl}
              subdomains="01234567"
              maxNativeZoom={18}
              maxZoom={19}
            />
            <TileLayer
              key="tdt-cia"
              className="tile-sat"
              url={tianditu.ciaUrl}
              subdomains="01234567"
              maxNativeZoom={18}
              maxZoom={19}
            />
          </>
        ) : (
          <TileLayer
            key="esri"
            className="tile-sat"
            attribution="Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            maxZoom={19}
          />
        )
      ) : tianditu ? (
        // 天地图 CGCS2000 与 WGS-84 厘米级一致（§7.1），marker 无需任何纠偏；
        // 矢量底图 vec_w + 中文注记 cva_w 两层叠加（注记层解决小区名等显示不全）
        <>
          <TileLayer
            key="tdt-vec"
            className="tile-tdt"
            attribution='&copy; <a href="https://www.tianditu.gov.cn/">天地图</a>'
            url={tianditu.vecUrl}
            subdomains="01234567"
            maxNativeZoom={18}
            maxZoom={19}
          />
          <TileLayer
            key="tdt-cva"
            className="tile-tdt"
            url={tianditu.cvaUrl}
            subdomains="01234567"
            maxNativeZoom={18}
            maxZoom={19}
          />
        </>
      ) : null}

      <MapClickLayer
        picking={placing || moving}
        refLinePicking={refLine != null}
        onPick={onPick}
        onRefLinePick={onRefLinePick ?? (() => {})}
        onBackgroundClick={onBackgroundClick}
      />
      <ContainerCursorClass placing={placing} moving={moving} refline={refLine != null} />
      {onBoundsChange && <MapBoundsReporter onBoundsChange={onBoundsChange} />}
      <FlyTo target={flyTarget} />
      <FitSpotsOnce spots={spots} />
      <MapControls onLocate={onLocate} locating={locating} showLocate={!trashMode} />

      <SpotLayer
        spots={spots}
        selectedId={selectedId}
        movingId={movingId}
        movingPos={movingPos}
        restoredIds={restoredIds}
        cluster={cluster}
        areaNames={areaNames}
        onSelect={onSelect}
        onMove={onMove}
      />

      {/* 日出/日落方位线：跟随选中机位与选定日期 */}
      {sunLines && <SunLayer lines={sunLines} />}

      {/* FOV 取景锥：跟随选中机位与勾选焦段 */}
      {fovCone && <FovLayer cone={fovCone} />}

      {/* 参考线（队列④，会话级）：多条红色实线 + 命令式可拖端点 + 延伸线（队列⑦） */}
      {refLine && (
        <RefLineLayer
          line={refLine}
          onEndpointMove={onRefLineEndpointMove}
          onPendingMove={onRefLinePendingMove}
          onExtToggle={onRefLineExtToggle}
          onExtMove={onRefLineExtMove}
        />
      )}

      {/* 搜索落点图钉：置于机位层之上（zIndexOffset 压过聚合圆盘），不可交互不挡点击 */}
      {searchPin && (
        <Marker
          key={`pin:${searchPin.lat},${searchPin.lng}`}
          position={[searchPin.lat, searchPin.lng]}
          icon={searchPinIcon}
          interactive={false}
          keyboard={false}
          zIndexOffset={2000}
        />
      )}
    </MapContainer>
  );
}
