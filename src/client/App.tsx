import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapView from './components/MapView';
import PlaceSearch from './components/PlaceSearch';
import SpotForm, { type SpotFormDraft } from './components/SpotForm';
import SpotDetail from './components/SpotDetail';
import PhotoViewer from './components/PhotoViewer';
import FilterBar, { type SourceScope } from './components/FilterBar';
import SpotCard from './components/SpotCard';
import ExportPanel from './components/ExportPanel';
import AccountModal from './components/AccountModal';
import GroupPanel from './components/GroupPanel';
import ShareSpotModal from './components/ShareSpotModal';
import UpdatePrompt from './components/UpdatePrompt';
import SvgFilters from './components/SvgFilters';
import { useAuth } from './hooks/useAuth';
import { spotMatchesQuery } from '../shared/filter';
import { fovFocalOptions, resolveFovLengthM } from '../shared/fov';
import { haversineDistanceM } from '../shared/geo';
import { bestLightTime, fromDateKey, getSunInfo, sortByBestLight, toDateKey } from '../shared/sun';
import type { BestLight } from '../shared/sun';
import { useSpotMutations, useSpots, useTrashSpots } from './hooks/useSpots';
import { usePhotoMutations, useSpotPhotos } from './hooks/usePhotos';
import { useAppConfig } from './hooks/useConfig';
import type { MapBounds } from './lib/search';
import { MIN_EXT_LENGTH_M } from './components/MapView';
import type { BaseLayer, FlyTarget, FovCone, RefLineState, SatSource, SunLines } from './components/MapView';
import SatSourcePicker from './components/SatSourcePicker';
import type { GeocodeResult, SpotCreateInput, SpotDTO } from '../shared/api';
import { EXPLORE_TAG } from '../shared/types';
import type { FilterQuery, SpotKind, VisitStatus } from '../shared/types';

/** 表单目标：新建（坐标）或编辑（机位） */
interface FormTarget {
  lat: number;
  lng: number;
  spot?: SpotDTO;
}

/** 移动模式：正被调整位置的机位与草稿坐标（确定才落库，取消即丢弃） */
interface MovingState {
  spot: SpotDTO;
  lat: number;
  lng: number;
}

export default function App() {
  const { user } = useAuth();
  const spotsQuery = useSpots();
  const { create, update, remove, restore, purge, setStatus } = useSpotMutations();

  /** 底图选择：null = 尚未手动选择（按配置派生默认；2026-12-02 起默认天地图，无 Key 回落标准） */
  const [layer, setLayer] = useState<BaseLayer | null>(null);
  /** 卫星档影像源（§7.15）：会话级，不落库 */
  const [satSource, setSatSource] = useState<SatSource>('esri');
  const [placing, setPlacing] = useState(false);
  const [formTarget, setFormTarget] = useState<FormTarget | null>(null);
  const [moving, setMoving] = useState<MovingState | null>(null);
  const [formDraft, setFormDraft] = useState<SpotFormDraft | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [flyTarget, setFlyTarget] = useState<FlyTarget | null>(null);
  const [viewingPhotoId, setViewingPhotoId] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterQuery>({});
  /** 来源筛选（Phase 2）：全部 / 我的 / 共享（本地过滤，不改服务端契约） */
  const [sourceScope, setSourceScope] = useState<SourceScope>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [shareSpotId, setShareSpotId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [trashMode, setTrashMode] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [confirmPurge, setConfirmPurge] = useState(false);
  /** 回收站模式地图显示开关：false=双显（金+红），true=仅显示已删除 */
  const [trashOnly, setTrashOnly] = useState(false);
  /** 刚恢复的机位：地图高亮 + 撤销入口 */
  const [recentlyRestoredIds, setRecentlyRestoredIds] = useState<Set<string>>(new Set());
  const [undoIds, setUndoIds] = useState<string[] | null>(null);
  /** 低缩放级别聚合邻近机位（§7.9），默认开启 */
  const [clusterOn, setClusterOn] = useState(true);
  /** 区域名称标签开关（§7.16 拍板：做但默认关）：开 = 区域 marker 常显名称 pill */
  const [areaNames, setAreaNames] = useState(false);
  /** 搜索落点图钉：选中候选后飞行定位的目标标记，10 秒自动消失 */
  const [searchPin, setSearchPin] = useState<{ lat: number; lng: number } | null>(null);
  /** 参考线工具（队列④，会话级不落库）：非 null=工具开启；pending=待配对点，pairs=已完成线段（可多条） */
  const [refLine, setRefLine] = useState<RefLineState | null>(null);
  /** 太阳光线选定日期（'YYYY-MM-DD'）：详情光线面板与列表最佳光线排序共享 */
  const [sunDateKey, setSunDateKey] = useState(() => toDateKey(new Date()));
  /** 列表按"最佳光线时间"排序（回收站模式入口隐藏且自动失效） */
  const [sortByLight, setSortByLight] = useState(false);
  /** FOV 勾选的焦段；null = 跟随默认（最长焦端），切换选中机位时重置 */
  const [fovFocals, setFovFocals] = useState<number[] | null>(null);

  const trashQuery = useTrashSpots(trashMode);
  const { data: appConfig } = useAppConfig();
  /** 地图当前视野（moveend 上报，ref 存储不触发重渲染）：供搜索做视野内查询/偏置 */
  const mapBoundsRef = useRef<MapBounds | null>(null);
  const getMapBounds = useCallback(() => mapBoundsRef.current, []);
  /** 天地图瓦片模板；null = 服务端未配置 Key（矢量底图档与卫星档影像源项均不可用） */
  const tianditu = useMemo(() => {
    const vec = appConfig?.tiandituVecUrl;
    const cva = appConfig?.tiandituCvaUrl;
    const img = appConfig?.tiandituImgUrl;
    const cia = appConfig?.tiandituCiaUrl;
    return vec && cva && img && cia ? { vecUrl: vec, cvaUrl: cva, imgUrl: img, ciaUrl: cia } : null;
  }, [appConfig]);
  /** 标准底图（OSM）开关：本地开发默认显示，生产默认隐藏（/api/config 下发，可 env 覆盖） */
  const standardBasemapEnabled = appConfig?.standardBasemapEnabled !== false;
  /** 可选底图集合：未配置天地图 Key 时不出现该档；标准底图关闭时隐藏「标准」；天地图排第一（默认档） */
  const layerOptions: BaseLayer[] = [
    ...(tianditu ? (['tianditu'] as BaseLayer[]) : []),
    ...(standardBasemapEnabled ? (['standard'] as BaseLayer[]) : []),
    'satellite',
  ];
  /** 有效底图：未手动选择时默认天地图（需 Key），无 Key 时回落标准（标准关闭则回落卫星）；不记忆上次选择 */
  const defaultLayer: BaseLayer = tianditu
    ? 'tianditu'
    : standardBasemapEnabled
      ? 'standard'
      : 'satellite';
  const effectiveLayer = layer && layerOptions.includes(layer) ? layer : defaultLayer;
  const layerLabel: Record<BaseLayer, string> = {
    standard: '标准',
    satellite: '卫星',
    tianditu: '天地图',
  };
  const activeSpots = useMemo(() => spotsQuery.data ?? [], [spotsQuery.data]);
  const trashSpots = useMemo(() => trashQuery.data ?? [], [trashQuery.data]);
  /** 列表/操作条数据源：回收站模式的列表只操作回收站条目 */
  const spots = trashMode ? trashSpots : activeSpots;
  /** 来源筛选（Phase 2）：回收站模式强制全部（回收站只含自己的已删除条目） */
  const activeSourceScope: SourceScope = trashMode ? 'all' : sourceScope;
  const scopedSpots = useMemo(
    () =>
      activeSourceScope === 'all'
        ? spots
        : spots.filter((s) =>
            activeSourceScope === 'mine' ? s.access === 'owner' : s.access === 'shared',
          ),
    [spots, activeSourceScope],
  );
  const allTags = useMemo(
    () => [...new Set(scopedSpots.flatMap((s) => s.tags))].sort(),
    [scopedSpots],
  );
  const hasConditionFilter =
    !!filter.q ||
    !!filter.kinds?.length ||
    !!filter.directionSectors?.length ||
    (filter.focalMin != null && filter.focalMax != null) ||
    !!filter.focalBand ||
    !!filter.visitStatuses?.length ||
    !!filter.explore ||
    !!filter.tags?.length;
  const hasFilter = hasConditionFilter || activeSourceScope !== 'all';
  const filterCount =
    (filter.q ? 1 : 0) +
    (filter.kinds?.length ? 1 : 0) +
    (filter.directionSectors?.length ? 1 : 0) +
    (filter.focalMin != null && filter.focalMax != null ? 1 : 0) +
    (filter.focalBand ? 1 : 0) +
    (filter.visitStatuses?.length ? 1 : 0) +
    (filter.explore ? 1 : 0) +
    (filter.tags?.length ? 1 : 0) +
    (activeSourceScope !== 'all' ? 1 : 0);
  // §2.1：筛选在前端执行（个人量级），shared/filter 两端复用；来源筛选先作用于当前列表/地图
  const filtered = useMemo(
    () =>
      hasConditionFilter
        ? scopedSpots.filter((s) => spotMatchesQuery(s, filter))
        : scopedSpots,
    [scopedSpots, filter, hasConditionFilter],
  );
  /** 地图数据源：回收站模式默认双显（金色=在库，红色=已删除），可切"仅显示已删除" */
  const mapSpots = useMemo(
    () => (trashMode && !trashOnly ? [...activeSpots, ...trashSpots] : spots),
    [trashMode, trashOnly, activeSpots, trashSpots, spots],
  );
  const mapScopedSpots = useMemo(
    () =>
      activeSourceScope === 'all'
        ? mapSpots
        : mapSpots.filter((s) =>
            activeSourceScope === 'mine' ? s.access === 'owner' : s.access === 'shared',
          ),
    [mapSpots, activeSourceScope],
  );
  const filteredMap = useMemo(
    () =>
      hasConditionFilter
        ? mapScopedSpots.filter((s) => spotMatchesQuery(s, filter))
        : mapScopedSpots,
    [mapScopedSpots, filter, hasConditionFilter],
  );
  /** 自己的未删除机位（Phase 2：导出仅限自己的机位，不含共享给自己的） */
  const ownActiveSpots = useMemo(
    () => activeSpots.filter((s) => s.access === 'owner'),
    [activeSpots],
  );
  /** 导出候选（§7.14）：始终基于自己的未删除机位（回收站条目不参与导出），随当前筛选联动 */
  const exportableIds = useMemo(
    () =>
      (hasConditionFilter
        ? ownActiveSpots.filter((s) => spotMatchesQuery(s, filter))
        : ownActiveSpots
      ).map((s) => s.id),
    [ownActiveSpots, filter, hasConditionFilter],
  );
  const selected = filteredMap.find((s) => s.id === selectedId) ?? null;
  const shareSpot = useMemo(
    () => (shareSpotId ? activeSpots.find((s) => s.id === shareSpotId && s.access === 'owner') ?? null : null),
    [shareSpotId, activeSpots],
  );

  /** 来源筛选 chip 计数（Phase 2） */
  const sourceCounts = useMemo(() => {
    let mine = 0;
    let shared = 0;
    for (const s of activeSpots) {
      if (s.access === 'owner') mine += 1;
      else shared += 1;
    }
    return { all: activeSpots.length, mine, shared };
  }, [activeSpots]);

  /** 标记类型计数（§7.16/§7.17）：类型 chips 上的「机位 N / 区域 M」，探索单独计数不重叠；随来源筛选联动 */
  const kindCounts = useMemo(() => {
    const counts = { spot: 0, area: 0 };
    for (const s of scopedSpots) {
      if (s.kind === 'spot' && s.isExplore) continue;
      counts[s.kind] += 1;
    }
    return counts;
  }, [scopedSpots]);

  /** 探索机位计数（§7.17）：FilterBar 布尔筛选 chip 上的「探索 N」；随来源筛选联动 */
  const exploreCount = useMemo(
    () => scopedSpots.filter((s) => s.isExplore).length,
    [scopedSpots],
  );

  /**
   * 拍摄状态统计（队列③，拍板：只在筛选模式下显示——随 FilterBar 呈现）：
   * 按当前列表数据源统计，且**跟随类型筛选联动**（§7.16/§7.17——类型选择含探索时，
   * 统计的就是所选类型（机位/探索/区域，OR）的口径，避免"筛了类型但计数含其他类型"的心智错位；
   * 其余条件不联动，与既有行为一致）；Phase 2 起也随来源筛选联动。
   */
  const visitCounts = useMemo(() => {
    const categoryActive = !!filter.kinds?.length || !!filter.explore;
    const scoped = categoryActive
      ? scopedSpots.filter((s) =>
          spotMatchesQuery(s, { kinds: filter.kinds, explore: filter.explore }),
        )
      : scopedSpots;
    const counts = { unvisited: 0, visited: 0, shot: 0 };
    for (const s of scoped) counts[s.visitStatus] += 1;
    return counts;
  }, [scopedSpots, filter.kinds, filter.explore]);

  const clearAllFilters = () => {
    setFilter({});
    setSourceScope('all');
  };

  const sunDate = useMemo(() => fromDateKey(sunDateKey), [sunDateKey]);
  /** 最佳光线（太阳方位对齐机位朝向的时刻）：排序开启时对当前列表逐机位计算 */
  const bestLightById = useMemo(() => {
    if (!sortByLight || trashMode) return null;
    const map = new Map<string, BestLight | null>();
    for (const s of filtered) map.set(s.id, bestLightTime(s.lat, s.lng, s.directionsDeg, sunDate));
    return map;
  }, [sortByLight, trashMode, filtered, sunDate]);
  const listedSpots = useMemo(
    () => (bestLightById ? sortByBestLight(filtered, bestLightById) : filtered),
    [filtered, bestLightById],
  );
  /** 选中机位的日出/日落方位线：移动中或已删除机位不画 */
  const sunLines = useMemo<SunLines | null>(() => {
    if (!selected || moving || selected.deletedAt != null) return null;
    const info = getSunInfo(selected.lat, selected.lng, sunDate);
    if (info.sunriseAzimuth == null || info.sunsetAzimuth == null) return null;
    return {
      lat: selected.lat,
      lng: selected.lng,
      sunriseAzimuth: info.sunriseAzimuth,
      sunsetAzimuth: info.sunsetAzimuth,
    };
  }, [selected, moving, sunDate]);

  /** FOV 可选焦段（区间两端，1-2 个）；未记录焦段为空 */
  const fovOptions = useMemo(
    () => (selected ? fovFocalOptions(selected.focalMin, selected.focalMax) : []),
    [selected],
  );
  /** FOV 当前勾选焦段：null 跟随默认（最长焦端）；残留勾选按当前可选过滤（防切机位瞬间闪错锥） */
  const effectiveFovFocals = useMemo(() => {
    if (fovOptions.length === 0) return [];
    if (fovFocals == null) return [fovOptions[fovOptions.length - 1]];
    return fovFocals.filter((f) => fovOptions.includes(f));
  }, [fovFocals, fovOptions]);
  const toggleFovFocal = (focal: number) =>
    setFovFocals((prev) => {
      const base =
        prev ?? (fovOptions.length > 0 ? [fovOptions[fovOptions.length - 1]] : []);
      return base.includes(focal) ? base.filter((f) => f !== focal) : [...base, focal];
    });

  /** FOV 锥长（队列②）：详情内直改即时 PATCH 落库（null=重置为默认 500m） */
  const updateFovLength = (m: number | null) => {
    if (!selected) return;
    update.mutate({ id: selected.id, patch: { fovLengthM: m } }, { onError: flashError });
  };

  /** 拍摄状态（队列③ + Phase 2）：详情一键切换；共享成员只更新自己的状态 */
  const setVisitStatus = (status: VisitStatus) => {
    if (!selected) return;
    setStatus.mutate({ id: selected.id, visitStatus: status }, { onError: flashError });
  };

  /** 区域↔机位互转（§7.16）：即时 PATCH kind，转换后打开编辑表单（转机位时可补朝向/焦段） */
  const convertKind = async (kind: SpotKind) => {
    if (!selected) return;
    try {
      const updated = await update.mutateAsync({ id: selected.id, patch: { kind } });
      setSelectedId(updated.id);
      setFormDraft(null);
      setFormTarget({ lat: updated.lat, lng: updated.lng, spot: updated });
      setFlash(kind === 'area' ? '已转为区域' : '已转为机位，可补充朝向与焦段');
    } catch (err) {
      flashError(err);
    }
  };

  /** 参考线工具开关（队列④）：关闭即清全部线；开启时进入连续绘制状态 */
  const toggleRefLine = () => {
    setRefLine((prev) => (prev ? null : { pending: null, pairs: [] }));
  };

  /** 端点拖动落位时间戳：拖动松手后的地图 click 不视为放点（防误加 pending 点） */
  const refLineDragGuardRef = useRef(0);

  /** 参考线放点（工具开启期间）：无待配对点 → 落 pending；有待配对点 → 完成一条线，可继续画下一条 */
  const handleRefLinePick = (lat: number, lng: number) => {
    if (Date.now() - refLineDragGuardRef.current < 300) return;
    setRefLine((prev) => {
      if (!prev) return prev;
      if (prev.pending == null) return { ...prev, pending: { lat, lng } };
      return {
        pending: null,
        pairs: [...prev.pairs, { a: prev.pending, b: { lat, lng }, exts: { a: null, b: null } }],
      };
    });
  };

  /** 线段端点拖动落位（dragend 提交；拖动期间 Leaflet 原生接管 marker，不与 React 争抢） */
  const handleRefLineEndpointMove = (
    index: number,
    which: 'a' | 'b',
    lat: number,
    lng: number,
  ) => {
    refLineDragGuardRef.current = Date.now();
    setRefLine((prev) =>
      prev
        ? {
            ...prev,
            pairs: prev.pairs.map((p, i) =>
              i === index ? { ...p, [which]: { lat, lng } } : p,
            ),
          }
        : prev,
    );
  };

  /** 待配对点拖动落位（dragend 提交） */
  const handleRefLinePendingMove = (lat: number, lng: number) => {
    refLineDragGuardRef.current = Date.now();
    setRefLine((prev) => (prev?.pending ? { ...prev, pending: { lat, lng } } : prev));
  };

  /** 延伸线切换（优化队列⑦：双击端点/尾点）：无 → 建（默认长度 = 主线长度），有 → 移除 */
  const handleRefLineExtToggle = (index: number, which: 'a' | 'b') => {
    setRefLine((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        pairs: prev.pairs.map((p, i) => {
          if (i !== index) return p;
          if (p.exts[which] != null) return { ...p, exts: { ...p.exts, [which]: null } };
          const len = Math.max(
            MIN_EXT_LENGTH_M,
            Math.round(haversineDistanceM(p.a.lat, p.a.lng, p.b.lat, p.b.lng)),
          );
          return { ...p, exts: { ...p.exts, [which]: len } };
        }),
      };
    });
  };

  /** 延伸尾点拖动落位（dragend 提交；null = 拖回端点收回） */
  const handleRefLineExtMove = (index: number, which: 'a' | 'b', lengthM: number | null) => {
    refLineDragGuardRef.current = Date.now();
    setRefLine((prev) =>
      prev
        ? {
            ...prev,
            pairs: prev.pairs.map((p, i) =>
              i === index ? { ...p, exts: { ...p.exts, [which]: lengthM } } : p,
            ),
          }
        : prev,
    );
  };
  /** FOV 取景锥：与 sunLines 同一套 gating（移动中/已删除不画），另需至少一个朝向与勾选焦段；每向一锥；
   *  锥长为机位属性（队列②），null 解析为默认 500m，固定不随地图缩放 */
  const fovCone = useMemo<FovCone | null>(() => {
    if (!selected || moving || selected.deletedAt != null) return null;
    if (selected.directionsDeg.length === 0 || effectiveFovFocals.length === 0) return null;
    return {
      lat: selected.lat,
      lng: selected.lng,
      headingsDeg: selected.directionsDeg,
      focals: effectiveFovFocals,
      lengthM: resolveFovLengthM(selected.fovLengthM),
    };
  }, [selected, moving, effectiveFovFocals]);

  const photosQuery = useSpotPhotos(selected?.id ?? null);
  const photoMuts = usePhotoMutations(selected?.id ?? null);
  const photos = photosQuery.data;
  const viewingPhoto = photos?.find((p) => p.id === viewingPhotoId) ?? null;
  const focalSuggestion = photos?.find((p) => p.exif.focal != null)?.exif.focal ?? null;

  // 切换选中机位时收起样张浮层
  useEffect(() => setViewingPhotoId(null), [selectedId]);

  // 切换选中机位时重置 FOV 焦段勾选（回到默认最长焦端）
  useEffect(() => setFovFocals(null), [selectedId]);

  // 天地图依赖服务端下发的模板；配置消失（如重启未带 Key）时退回标准图层（标准底图关闭则回落卫星）；
  // 标准底图被开关隐藏时清掉手选状态；卫星档影像源同理：天地图影像不可用时回落 Esri 现行（§7.15）
  useEffect(() => {
    if (layer === 'tianditu' && !tianditu) setLayer(standardBasemapEnabled ? 'standard' : null);
    if (layer === 'standard' && !standardBasemapEnabled) setLayer(null);
    if (satSource === 'tdt' && !tianditu) setSatSource('esri');
  }, [layer, satSource, tianditu, standardBasemapEnabled]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(t);
  }, [flash]);

  // 刚恢复机位的高亮：30 秒后自动消退（配合徽标 + 辉光 + 置顶，方便在密集地图上定位）
  useEffect(() => {
    if (recentlyRestoredIds.size === 0) return;
    const t = setTimeout(() => setRecentlyRestoredIds(new Set()), 30_000);
    return () => clearTimeout(t);
  }, [recentlyRestoredIds]);

  // 撤销入口：10 秒后自动消失（之后仍可单独软删除找回）
  useEffect(() => {
    if (!undoIds) return;
    const t = setTimeout(() => setUndoIds(null), 10_000);
    return () => clearTimeout(t);
  }, [undoIds]);

  // 搜索落点图钉：10 秒后自动消失（再次选中候选会替换坐标并重置计时）
  useEffect(() => {
    if (!searchPin) return;
    const t = setTimeout(() => setSearchPin(null), 10_000);
    return () => clearTimeout(t);
  }, [searchPin]);

  const flashError = (err: unknown) =>
    setFlash(err instanceof Error ? err.message : '操作失败，请重试');

  const flyTo = (lat: number, lng: number, zoom?: number) =>
    setFlyTarget({ lat, lng, zoom, k: Date.now() });

  /** 场景 C：野外一键"标记我所在位置"——定位即进入建点表单 */
  const locateMe = () => {
    if (!('geolocation' in navigator)) {
      setFlash('当前浏览器不支持定位，可直接在地图上点选位置');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude, longitude } = pos.coords;
        flyTo(latitude, longitude, 16);
        if (moving) {
          // 移动模式下定位 = 把机位草稿坐标移到当前位置
          setMoving((m) => (m ? { ...m, lat: latitude, lng: longitude } : m));
          return;
        }
        setFormTarget({ lat: latitude, lng: longitude });
      },
      (err) => {
        setLocating(false);
        setFlash(
          err.code === err.PERMISSION_DENIED
            ? '定位权限被拒绝，可在浏览器设置中开启，或直接在地图上点选位置'
            : '定位失败，请到开阔处重试，或直接在地图上点选位置',
        );
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  };

  const saveSpot = async (input: SpotCreateInput) => {
    try {
      if (formTarget?.spot) {
        const wasExplore = formTarget.spot.isExplore;
        const updated = await update.mutateAsync({ id: formTarget.spot.id, patch: input });
        setSelectedId(formTarget.spot.id);
        // 探索转正（§7.17）：标签由服务端转场钩子补（标签满 20 时会跳过）
        if (wasExplore && !input.isExplore) {
          setFlash(
            updated.tags.includes(EXPLORE_TAG)
              ? `已转为正式机位，并添加标签「${EXPLORE_TAG}」`
              : '已转为正式机位',
          );
        }
      } else {
        const spot = await create.mutateAsync(input);
        setSelectedId(spot.id);
        flyTo(spot.lat, spot.lng, 15);
      }
      setFormTarget(null);
      setFormDraft(null);
    } catch (err) {
      flashError(err);
    }
  };

  /** 编辑表单「更改位置」：暂存表单草稿并关闭表单，进入地图移动模式 */
  const startRelocate = (draft: SpotFormDraft) => {
    if (!formTarget?.spot) return;
    setFormDraft(draft);
    setFormTarget(null);
    setMoving({ spot: formTarget.spot, lat: formTarget.spot.lat, lng: formTarget.spot.lng });
  };

  /** 移动模式确认：坐标落库后回到编辑表单（草稿恢复，坐标为新值） */
  const confirmMove = async () => {
    if (!moving) return;
    try {
      const updated = await update.mutateAsync({
        id: moving.spot.id,
        patch: { lat: moving.lat, lng: moving.lng },
      });
      setSelectedId(updated.id);
      setMoving(null);
      setFormTarget({ lat: updated.lat, lng: updated.lng, spot: updated });
      setFlash('机位位置已更新');
    } catch (err) {
      flashError(err);
    }
  };

  /** 移动模式取消：丢弃草稿坐标（marker 回弹原位），回到编辑表单 */
  const cancelMove = () => {
    if (!moving) return;
    setFormTarget({ lat: moving.spot.lat, lng: moving.spot.lng, spot: moving.spot });
    setMoving(null);
    setFlash('已取消移动，位置未变更');
  };

  const deleteSpot = async (id: string) => {
    try {
      await remove.mutateAsync(id);
      setSelectedId(null);
      setFlash('已移入回收站：可从右上角回收站找回');
    } catch (err) {
      flashError(err);
    }
  };

  const clearTrashSelection = () => {
    setCheckedIds(new Set());
    setConfirmPurge(false);
  };

  const restoreSpots = async (ids: string[]) => {
    try {
      await restore.mutateAsync(ids);
      clearTrashSelection();
      // 仅显已删除模式下，恢复后机位不在地图集合里，收起详情；双显模式下保留选中（当场变金）
      if (trashOnly && selectedId && ids.includes(selectedId)) setSelectedId(null);
      setRecentlyRestoredIds(new Set(ids));
      setUndoIds(ids);
    } catch (err) {
      flashError(err);
    }
  };

  /** 撤销恢复 = 再次软删除，原路回回收站（不碰任何文件，零风险） */
  const undoRestore = async () => {
    if (!undoIds) return;
    const ids = undoIds;
    setUndoIds(null);
    try {
      await Promise.all(ids.map((id) => remove.mutateAsync(id)));
      setRecentlyRestoredIds(new Set());
      setFlash(`已撤销恢复，${ids.length} 个机位回到回收站`);
    } catch (err) {
      flashError(err);
    }
  };

  const purgeSpots = async (ids: string[]) => {
    try {
      await purge.mutateAsync(ids);
      clearTrashSelection();
      if (selectedId && ids.includes(selectedId)) setSelectedId(null);
      setFlash(`已彻底删除 ${ids.length} 个机位（含样张文件）`);
    } catch (err) {
      flashError(err);
    }
  };

  const toggleTrashMode = () => {
    setTrashMode(!trashMode);
    setSelectedId(null);
    setViewingPhotoId(null);
    setMoving(null);
    setFormDraft(null);
    setRecentlyRestoredIds(new Set());
    setUndoIds(null);
    clearTrashSelection();
  };

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setConfirmPurge(false);
  };

  /** 顶部「筛选」总开关（方案 B，2026-11-08 用户拍板）：桌面切换面板+列表；
   * 手机同时切换底部抽屉（点筛选直接打开抽屉+面板，再点一起收起）。
   * 筛选条件不清空，地图继续按条件过滤（按钮角标提示生效中）。 */
  const toggleFilterPanel = () => {
    if (window.matchMedia('(max-width: 767px)').matches) {
      if (filterOpen) {
        setFilterOpen(false);
        setDrawerOpen(false);
      } else {
        setFilterOpen(true);
        setDrawerOpen(true);
      }
      return;
    }
    setFilterOpen((v) => !v);
  };

  /**
   * 筛选面板 + 结果列表（桌面在左列内联，手机在底部抽屉内复用）。
   * 方案 B（2026-11-08 用户拍板）：顶部「筛选」是筛选工作区总开关——关闭时面板与结果一起收起
   * （筛选条件保留、地图继续按条件过滤，按钮数字角标提示生效中）；手机点「筛选」直接打开抽屉+面板，
   * 再点一起收起。回收站模式仍强制显示列表（批量勾选/恢复需要）。
   */
  const filterAndList = (alwaysList: boolean) => (
    <>
      {filterOpen && (
        <FilterBar
          value={filter}
          allTags={allTags}
          kindCounts={kindCounts}
          exploreCount={exploreCount}
          visitCounts={visitCounts}
          onChange={setFilter}
          sourceScope={trashMode ? undefined : sourceScope}
          onSourceScopeChange={trashMode ? undefined : setSourceScope}
          sourceCounts={trashMode ? undefined : sourceCounts}
        />
      )}
      {(alwaysList || filterOpen || trashMode) && (
        <div className="mt-2">
          <p className="mb-1.5 px-1 text-[11px] text-fog">
            {trashMode
              ? `回收站 · ${filtered.length} 个机位`
              : hasFilter
                ? `命中 ${filtered.length} / 共 ${spots.length} 个机位`
                : `全部 ${spots.length} 个机位`}
            {hasFilter && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="ml-2 text-gold hover:underline"
              >
                清除筛选
              </button>
            )}
            {!filterOpen && !trashMode && (
              <button
                type="button"
                onClick={() => setFilterOpen(true)}
                className="ml-2 text-gold hover:underline"
              >
                筛选
              </button>
            )}
            {!trashMode && (
              <button
                type="button"
                onClick={() => setSortByLight((v) => !v)}
                title="按选定日期太阳方位与机位朝向对齐的时刻排序，早→晚即一天的拍摄路线"
                className={`ml-2 transition-colors ${
                  sortByLight ? 'text-gold' : 'text-fog hover:text-chalk'
                }`}
              >
                {sortByLight
                  ? `最佳光线排序 · ${sunDateKey === toDateKey(new Date()) ? '今天' : sunDateKey.slice(5)}`
                  : '按最佳光线排序'}
              </button>
            )}
          </p>

          {trashMode && filtered.length > 0 && (
            <div className="mb-2 flex items-center gap-2 rounded-lg border border-red-400/40 bg-panel/90 px-2.5 py-2 text-xs backdrop-blur-sm">
              <button
                type="button"
                onClick={() =>
                  setCheckedIds(
                    checkedIds.size >= filtered.length
                      ? new Set()
                      : new Set(filtered.map((s) => s.id)),
                  )
                }
                className="text-fog hover:text-chalk"
              >
                {checkedIds.size >= filtered.length && filtered.length > 0 ? '取消全选' : '全选'}
              </button>
              <span className="text-fog">已选 {checkedIds.size}</span>
              <span className="flex-1" />
              {checkedIds.size > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => void restoreSpots([...checkedIds])}
                    className="rounded border border-gold/50 px-2 py-1 text-gold hover:bg-gold/10"
                  >
                    恢复
                  </button>
                  {confirmPurge ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void purgeSpots([...checkedIds])}
                        className="rounded border border-red-400/60 bg-red-400/10 px-2 py-1 text-red-300"
                      >
                        确认清空
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmPurge(false)}
                        className="text-fog hover:text-chalk"
                      >
                        取消
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmPurge(true)}
                      className="rounded border border-line px-2 py-1 text-fog hover:border-red-400/60 hover:text-red-300"
                    >
                      彻底删除
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          <ul className="flex flex-col gap-1.5">
            {listedSpots.map((s) => (
              <SpotCard
                key={s.id}
                spot={s}
                selected={s.id === selectedId}
                onClick={() => {
                  setSelectedId(s.id);
                  flyTo(s.lat, s.lng, 15);
                  setDrawerOpen(false);
                }}
                checkable={trashMode}
                checked={checkedIds.has(s.id)}
                onCheck={() => toggleChecked(s.id)}
                bestLight={bestLightById?.get(s.id) ?? null}
              />
            ))}
          </ul>
          {filtered.length === 0 && (
            <p className="rounded-md border border-dashed border-line px-3 py-4 text-center text-xs text-fog">
              {trashMode
                ? '回收站是空的'
                : hasConditionFilter
                  ? '没有命中条件'
                  : activeSourceScope === 'shared'
                    ? '还没有共享给你的机位'
                    : activeSourceScope === 'mine'
                      ? '你还没有机位'
                      : '没有机位'}
            </p>
          )}
        </div>
      )}
    </>
  );

  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* 全局 SVG 滤镜定义（天地图定向压紫等，供 CSS filter url(#) 引用） */}
      <SvgFilters />
      <MapView
        spots={filteredMap}
        selectedId={selectedId}
        placing={placing}
        movingId={moving?.spot.id ?? null}
        movingPos={moving ? { lat: moving.lat, lng: moving.lng } : null}
        layer={effectiveLayer}
        satSource={satSource}
        tianditu={tianditu}
        flyTarget={flyTarget}
        locating={locating}
        trashMode={trashMode}
        restoredIds={recentlyRestoredIds}
        cluster={clusterOn}
        areaNames={areaNames}
        onSelect={(s) => setSelectedId(s.id)}
        onPick={(lat, lng) => {
          if (moving) {
            setMoving((m) => (m ? { ...m, lat, lng } : m));
            return;
          }
          setPlacing(false);
          setFormTarget({ lat, lng });
        }}
        onBackgroundClick={() => setSelectedId(null)}
        onMove={(id, lat, lng) => {
          // 仅移动模式下该机位可拖：只更新草稿坐标，确定时才落库
          setMoving((m) => (m && m.spot.id === id ? { ...m, lat, lng } : m));
        }}
        onLocate={locateMe}
        onBoundsChange={(b) => {
          mapBoundsRef.current = b;
        }}
        searchPin={searchPin}
        sunLines={sunLines}
        fovCone={fovCone}
        refLine={refLine}
        onRefLinePick={handleRefLinePick}
        onRefLineEndpointMove={handleRefLineEndpointMove}
        onRefLinePendingMove={handleRefLinePendingMove}
        onRefLineExtToggle={handleRefLineExtToggle}
        onRefLineExtMove={handleRefLineExtMove}
      />

      {/* 顶部浮层：搜索 + 筛选列表（左） / 筛选入口 + 底图切换（右） */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-[1000] flex items-start justify-between gap-3 p-3 md:p-4">
        <div className="flex max-h-[calc(100vh-8rem)] w-full max-w-[340px] flex-col gap-2">
          <PlaceSearch
            onPick={(r: GeocodeResult) => {
              flyTo(r.lat, r.lng, 15);
              setSearchPin({ lat: r.lat, lng: r.lng });
            }}
            getMapBounds={getMapBounds}
            tiandituSearchUrl={appConfig?.tiandituSearchUrl ?? null}
          />
          <div className="pointer-events-auto min-h-0 flex-1 overflow-y-auto pr-0.5 max-md:hidden">
            {filterAndList(false)}
          </div>
        </div>

        {/* min-w-0（不用 shrink-0）：允许右簇收缩到可用宽度，flex-wrap 才能在窄视口把放不下的
            控件换到第二行——shrink-0 会让容器保持内容宽，手机端按钮溢出视口外（2026-10-25 实测
            355px 视口下「切换底图」右缘 410px、影像源切换器右缘 563px，右簇 490px 单行不换行） */}
        <div className="pointer-events-auto flex min-w-0 flex-wrap justify-end items-start gap-2">
          <button
            type="button"
            onClick={() => setClusterOn((v) => !v)}
            aria-label="聚合邻近机位"
            aria-pressed={clusterOn}
            title={clusterOn ? '聚合邻近机位：开' : '聚合邻近机位：关'}
            className={`grid h-[30px] w-[30px] place-items-center rounded-lg border backdrop-blur transition-colors ${
              clusterOn
                ? 'border-gold/60 bg-gold/15 text-gold'
                : 'border-line bg-panel/85 text-fog hover:text-chalk'
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="9" strokeDasharray="3 2.6" />
              <circle cx="9.2" cy="9.8" r="1.5" fill="currentColor" stroke="none" />
              <circle cx="15" cy="9" r="1.5" fill="currentColor" stroke="none" />
              <circle cx="12" cy="14.8" r="1.5" fill="currentColor" stroke="none" />
            </svg>
          </button>
          {/* 区域名称标签开关（§7.16 拍板：默认关）：开 = 区域 marker 常显名称（规划职责刚需） */}
          <button
            type="button"
            onClick={() => setAreaNames((v) => !v)}
            aria-label="区域名称"
            aria-pressed={areaNames}
            title={areaNames ? '区域名称：开' : '区域名称：关'}
            className={`grid h-[30px] w-[30px] place-items-center rounded-lg border backdrop-blur transition-colors ${
              areaNames
                ? 'border-area/60 bg-area/15 text-area'
                : 'border-line bg-panel/85 text-fog hover:text-chalk'
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
              <path d="M3 19L9.5 8l3.5 6L16 11l5 8z" />
              <path d="M14 5.5h1M17.5 5.5h.01" strokeLinecap="round" />
            </svg>
          </button>
          {refLine ? (
            <button
              type="button"
              onClick={toggleRefLine}
              title="参考线：开"
              className="flex items-center gap-1.5 rounded-lg border border-red-400/60 bg-red-400/15 px-3 py-2 text-xs text-red-300 backdrop-blur transition-colors"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M5 19L19 5" />
                <circle cx="5" cy="19" r="1.6" fill="currentColor" stroke="none" />
                <circle cx="19" cy="5" r="1.6" fill="currentColor" stroke="none" />
              </svg>
              结束参考线{refLine.pairs.length > 0 ? ` · ${refLine.pairs.length} 条` : ''}
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleRefLine}
              aria-label="参考线工具"
              aria-pressed={false}
              title="参考线：关"
              className="grid h-[30px] w-[30px] place-items-center rounded-lg border border-line bg-panel/85 text-fog backdrop-blur transition-colors hover:text-chalk"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M5 19L19 5" />
                <circle cx="5" cy="19" r="1.6" fill="currentColor" stroke="none" />
                <circle cx="19" cy="5" r="1.6" fill="currentColor" stroke="none" />
              </svg>
            </button>
          )}
          {trashMode && (
            <button
              type="button"
              onClick={() => setTrashOnly((v) => !v)}
              title="切换地图上是否同时显示未删除的机位"
              className={`flex items-center rounded-lg border px-3 py-2 text-xs backdrop-blur transition-colors ${
                trashOnly
                  ? 'border-red-400/60 bg-red-400/15 text-red-300'
                  : 'border-line bg-panel/85 text-fog hover:text-chalk'
              }`}
            >
              {trashOnly ? '显示全部' : '仅显示已删除'}
            </button>
          )}
          <button
            type="button"
            onClick={toggleTrashMode}
            aria-label="回收站"
            title="回收站"
            className={`grid h-[30px] w-[30px] place-items-center rounded-lg border backdrop-blur transition-colors ${
              trashMode
                ? 'border-red-400/60 bg-red-400/15 text-red-300'
                : 'border-line bg-panel/85 text-fog hover:text-chalk'
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setAccountOpen(true)}
            aria-label="账号"
            title={`账号：${user.username}`}
            className="grid h-[30px] w-[30px] place-items-center rounded-lg border border-line bg-panel/85 text-fog backdrop-blur transition-colors hover:text-chalk"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="8" r="3.2" />
              <path d="M5.5 19.5c.8-3 3.2-4.5 6.5-4.5s5.7 1.5 6.5 4.5" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            aria-label="导出机位"
            title="导出机位"
            className="grid h-[30px] w-[30px] place-items-center rounded-lg border border-line bg-panel/85 text-fog backdrop-blur transition-colors hover:text-chalk"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M12 15V3m0 0L8 7m4-4l4 4" />
              <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
            </svg>
          </button>
          <button
            type="button"
            onClick={toggleFilterPanel}
            className={`relative flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs backdrop-blur transition-colors ${
              hasFilter
                ? 'border-gold/60 bg-gold/15 text-gold'
                : 'border-line bg-panel/85 text-fog hover:text-chalk'
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 6h16M7 12h10M10 18h4" />
            </svg>
            筛选
            {filterCount > 0 && (
              <span className="absolute -right-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-gold px-1 font-mono text-[10px] text-ink">
                {filterCount}
              </span>
            )}
          </button>
          {/* 底图切换控件（按配置显示 天地图/标准/卫星，标准底图可由开关隐藏）+ 卫星档影像源子控件。
              子控件渲染在底图控件正下方（§7.15 用户定稿 UI，2026-10-25 二次反馈：
              不要独立按钮，选到卫星时在其下方出现源选项）。
              桌面：三档 segmented；手机：单按钮循环（header 放不下四组控件）。 */}
          <div className="flex flex-col items-end gap-1.5">
            <button
              type="button"
              onClick={() =>
                setLayer(layerOptions[(Math.max(layerOptions.indexOf(effectiveLayer), 0) + 1) % layerOptions.length])
              }
              aria-label="切换底图"
              title="切换底图"
              className="flex items-center gap-1.5 rounded-lg border border-line bg-panel/85 px-3 py-2 text-xs text-fog backdrop-blur transition-colors hover:text-chalk md:hidden"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="9" height="9" rx="1.5" />
                <rect x="12" y="11" width="9" height="9" rx="1.5" />
              </svg>
              {layerLabel[effectiveLayer]}
            </button>
            <div className="hidden rounded-lg border border-line bg-panel/85 p-0.5 backdrop-blur md:flex">
              {layerOptions.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setLayer(value)}
                  className={`rounded-md px-3 py-1.5 text-xs transition-colors ${
                    effectiveLayer === value ? 'bg-gold text-ink' : 'text-fog hover:text-chalk'
                  }`}
                >
                  {layerLabel[value]}
                </button>
              ))}
            </div>
            {/* 源条仅在配置天地图 Key 后随卫星档出现（未配置时只有 Esri 一个源，切换条无意义） */}
            {effectiveLayer === 'satellite' && tianditu && (
              <SatSourcePicker value={satSource} onChange={setSatSource} />
            )}
          </div>
        </div>
      </header>

      {/* 详情面板（选中机位）：桌面右侧固定，手机为底部抽屉；移动模式下让位给全屏地图 */}
      {selected && !moving && (
        <aside className="absolute inset-x-3 bottom-3 z-[1000] flex max-h-[62vh] flex-col md:inset-x-auto md:left-auto md:right-4 md:top-20 md:bottom-4 md:max-h-none md:w-[380px]">
          <SpotDetail
            spot={selected}
            photos={photos}
            uploading={photoMuts.upload.isPending}
            fovOptions={fovOptions}
            fovFocals={effectiveFovFocals}
            onToggleFocal={toggleFovFocal}
            fovLengthM={resolveFovLengthM(selected.fovLengthM)}
            onFovLengthChange={updateFovLength}
            onSetVisitStatus={setVisitStatus}
            onConvertKind={(k) => void convertKind(k)}
            sunDate={sunDateKey}
            onSunDateChange={setSunDateKey}
            onClose={() => setSelectedId(null)}
            onEdit={() => {
              setFormDraft(null);
              setFormTarget({ lat: selected.lat, lng: selected.lng, spot: selected });
            }}
            onDelete={() => deleteSpot(selected.id)}
            onShare={
              selected.access === 'owner' && selected.deletedAt == null
                ? () => setShareSpotId(selected.id)
                : undefined
            }
            onRestore={() => void restoreSpots([selected.id])}
            onPurge={() => void purgeSpots([selected.id])}
            onUpload={(files) => photoMuts.upload.mutate(files, { onError: flashError })}
            onViewPhoto={(p) => setViewingPhotoId(p.id)}
          />
        </aside>
      )}

      {/* 样张大图浮层 */}
      {selected && viewingPhoto && (
        <PhotoViewer
          photo={viewingPhoto}
          readOnly={selected.access !== 'owner'}
          onClose={() => setViewingPhotoId(null)}
          onUpdate={(patch) =>
            photoMuts.update.mutate(
              { id: viewingPhoto.id, patch },
              { onError: flashError },
            )
          }
          onDelete={() =>
            photoMuts.remove.mutate(viewingPhoto.id, {
              onSuccess: () => setViewingPhotoId(null),
              onError: flashError,
            })
          }
        />
      )}

      {/* 底部主行动：移动模式横幅 / 添加机位 / 放置模式横幅（手机端详情展开或回收站模式时让位） */}
      <div
        className={`absolute bottom-5 left-1/2 z-[1000] -translate-x-1/2 ${
          (selected || trashMode) && !moving ? 'max-md:hidden' : ''
        }`}
      >
        {moving ? (
          <div className="viewfinder flex max-w-[92vw] items-center gap-2 rounded-full border border-line bg-panel/90 py-2 pl-4 pr-2 shadow-xl shadow-black/40 backdrop-blur sm:gap-3 sm:pl-5">
            <span className="vf-b" />
            <span className="inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-gold" />
            <span className="truncate text-sm text-chalk">
              拖动标记或点击地图，调整「{moving.spot.name || '未命名机位'}」位置
            </span>
            <span className="hidden shrink-0 font-mono text-[10px] text-fog md:inline">
              {moving.lat.toFixed(6)}, {moving.lng.toFixed(6)}
            </span>
            <button
              type="button"
              onClick={cancelMove}
              className="shrink-0 rounded-full border border-line px-3 py-1 text-xs text-fog transition-colors hover:border-gold/50 hover:text-gold"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void confirmMove()}
              disabled={update.isPending}
              className="shrink-0 rounded-full bg-gold px-3.5 py-1 text-xs font-medium text-ink transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {update.isPending ? '保存中…' : '确定'}
            </button>
          </div>
        ) : !trashMode && (
          placing ? (
            <div className="viewfinder flex items-center gap-3 rounded-full border border-line bg-panel/90 py-2 pl-5 pr-2 shadow-xl shadow-black/40 backdrop-blur">
              <span className="vf-b" />
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-gold" />
              <span className="text-sm text-chalk">在地图上点击，钉下机位位置</span>
              <button
                type="button"
                onClick={() => setPlacing(false)}
                className="rounded-full border border-line px-3 py-1 text-xs text-fog transition-colors hover:border-gold/50 hover:text-gold"
              >
                取消
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              {spots.length === 0 && !spotsQuery.isPending && (
                <p className="rounded-full border border-line bg-panel/85 px-4 py-1.5 text-xs text-fog backdrop-blur">
                  点击下方按钮，在地图上钉下第一个机位
                </p>
              )}
              <button
                type="button"
                onClick={() => setPlacing(true)}
                className="viewfinder flex items-center gap-2 rounded-full bg-gold px-5 py-2.5 text-sm font-medium text-ink shadow-xl shadow-black/40 transition-transform hover:scale-[1.03]"
              >
                <span className="vf-b" />
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M12 21s-7-6.4-7-11a7 7 0 1 1 14 0c0 4.6-7 11-7 11z" />
                  <circle cx="12" cy="10" r="2.5" />
                </svg>
                添加机位
              </button>
            </div>
          )
        )}
      </div>

      {/* 移动端：列表/筛选入口 + 底部抽屉 */}
      {!drawerOpen && (
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className={`absolute bottom-5 left-3 z-[1000] flex items-center gap-1.5 rounded-full border border-line bg-panel/90 px-3.5 py-2.5 text-xs text-chalk shadow-lg shadow-black/30 backdrop-blur md:hidden ${
            selected ? 'max-md:hidden' : ''
          }`}
        >
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 6h16M4 12h16M4 18h10" />
          </svg>
          列表{spots.length > 0 ? ` · ${filtered.length}` : ''}
        </button>
      )}
      {drawerOpen && (
        <div className="fixed inset-0 z-[1050] md:hidden">
          <div className="absolute inset-0 bg-black/50" onMouseDown={() => setDrawerOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 max-h-[72vh] overflow-y-auto rounded-t-2xl border-t border-line bg-panel/95 p-3 pb-6 backdrop-blur">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/20" />
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-[10px] tracking-[0.25em] text-gold">SPOT LIST</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded p-1 text-fog hover:text-chalk"
                aria-label="收起"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            {filterAndList(true)}
          </div>
        </div>
      )}

      {/* 表单（新建 / 编辑） */}
      {formTarget && (
        <SpotForm
          target={{ lat: formTarget.lat, lng: formTarget.lng }}
          spot={formTarget.spot}
          draft={formDraft}
          suggestions={allTags}
          focalSuggestion={focalSuggestion}
          saving={create.isPending || update.isPending}
          error={create.error instanceof Error ? create.error.message : update.error instanceof Error ? update.error.message : null}
          onCancel={() => {
            setFormTarget(null);
            setFormDraft(null);
          }}
          onRelocate={startRelocate}
          onSubmit={(input) => void saveSpot(input)}
        />
      )}

      {/* 账号（Phase 1/2）：用户信息 / 备份导出与导入 / 我的组 / 修改密码 / 退出登录 */}
      {accountOpen && (
        <AccountModal
          onClose={() => setAccountOpen(false)}
          onOpenGroups={() => setGroupsOpen(true)}
        />
      )}

      {/* 我的组（Phase 2） */}
      {groupsOpen && <GroupPanel onClose={() => setGroupsOpen(false)} />}

      {/* 分享机位到组（Phase 2，仅所有者） */}
      {shareSpot && <ShareSpotModal spot={shareSpot} onClose={() => setShareSpotId(null)} />}

      {/* 导出机位（§7.14）：仅自己的未删除机位；回收站模式下强制全部 */}
      {exportOpen && (
        <ExportPanel
          onClose={() => setExportOpen(false)}
          filteredIds={exportableIds}
          totalCount={ownActiveSpots.length}
          hasFilter={hasFilter && !trashMode}
        />
      )}

      {/* 恢复撤销（仅回收站操作产生，底部中央无冲突） */}
      {undoIds && (
        <div className="fixed bottom-5 left-1/2 z-[1150] flex -translate-x-1/2 items-center gap-3 rounded-full border border-gold/50 bg-panel/95 py-2 pl-5 pr-2 shadow-xl shadow-black/40 backdrop-blur">
          <span className="text-sm text-chalk">已恢复 {undoIds.length} 个机位</span>
          <button
            type="button"
            onClick={() => void undoRestore()}
            className="rounded-full bg-gold px-3.5 py-1.5 text-xs font-medium text-ink"
          >
            撤销
          </button>
          <button
            type="button"
            onClick={() => setUndoIds(null)}
            className="rounded-full border border-line px-3 py-1.5 text-xs text-fog transition-colors hover:text-chalk"
          >
            关闭
          </button>
        </div>
      )}

      {/* 操作反馈 */}
      {flash && (
        <div className="absolute bottom-5 left-5 z-[1100] max-w-xs rounded-lg border border-gold/40 bg-panel/95 px-4 py-3 text-xs leading-5 text-chalk shadow-xl shadow-black/40">
          {flash}
        </div>
      )}

      {/* PWA 新版本提示（用户确认刷新，不再强制重载） */}
      <UpdatePrompt />
    </div>
  );
}
