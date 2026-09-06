import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { SpotDTO } from '../../shared/api';
import type { MapBounds } from '../lib/search';

export interface FlyTarget {
  lat: number;
  lng: number;
  zoom?: number;
  /** 变更序号：同坐标重复 flyTo 也能触发 */
  k: number;
}

export type BaseLayer = 'standard' | 'satellite' | 'tianditu';

/** 天地图瓦片模板（服务端 /api/config 下发，含 tk）；null = 未配置 Key，图层不可用 */
export interface TiandituLayers {
  vecUrl: string;
  cvaUrl: string;
}

interface MapViewProps {
  spots: SpotDTO[];
  selectedId: string | null;
  placing: boolean;
  /** 移动模式：仅该机位可拖动；movingPos 为未落库的草稿坐标覆写 */
  movingId: string | null;
  movingPos: { lat: number; lng: number } | null;
  layer: BaseLayer;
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
}

const DEFAULT_CENTER: [number, number] = [39.909, 116.397]; // 天安门附近，作为空库默认视野

/**
 * 机位标记：金色圆盘 + 朝向箭头；回收站机位为暗红圆盘 + 叉线；
 * 刚恢复的机位加绿色虚线光环；选中态加取景环
 */
function spotIcon(spot: SpotDTO, selected: boolean, restored: boolean): L.DivIcon {
  const deleted = spot.deletedAt != null;
  const inner = deleted
    ? `<svg viewBox="0 0 24 24"><path d="M8 8l8 8M16 8l-8 8" stroke="#fecaca" stroke-width="2.4" stroke-linecap="round"/></svg>`
    : spot.directionDeg != null
      ? `<svg viewBox="0 0 24 24" style="transform:rotate(${spot.directionDeg}deg)"><path d="M12 4.5l5.6 13-5.6-3.4-5.6 3.4z" fill="#0c0a09"/></svg>`
      : `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.6" fill="#0c0a09"/></svg>`;
  return L.divIcon({
    className: `spot-marker${deleted ? ' is-deleted' : ''}${restored ? ' is-restored' : ''}${selected ? ' is-selected' : ''}`,
    html: `<span class="spot-marker__disc">${inner}</span><span class="spot-marker__ring"></span>${
      restored ? '<span class="spot-marker__badge">已恢复</span>' : ''
    }`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

/** 取点模式（新建放置 / 更改位置）点击取点；否则点击空白取消选中 */
function MapClickLayer({
  picking,
  onPick,
  onBackgroundClick,
}: {
  picking: boolean;
  onPick: (lat: number, lng: number) => void;
  onBackgroundClick: () => void;
}) {
  useMapEvents({
    click(e) {
      if (picking) onPick(e.latlng.lat, e.latlng.lng);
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

export default function MapView({
  spots,
  selectedId,
  placing,
  movingId,
  movingPos,
  layer,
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
}: MapViewProps) {
  const moving = movingId != null;
  return (
    <MapContainer
      center={DEFAULT_CENTER}
      zoom={11}
      zoomControl={false}
      attributionControl
      className={`h-full w-full${placing ? ' placing' : ''}${moving ? ' moving' : ''}`}
    >
      {/* 四层显式 key：切换必须卸载重挂。同位置 TileLayer 若复用实例走 setUrl 补丁更新，
          会导致 attribution 残留与瓦片淡入竞态（2026-09 踩坑，见 AGENTS.md） */}
      {layer === 'standard' ? (
        <TileLayer
          key="osm"
          className="tile-dim"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 贡献者'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />
      ) : layer === 'satellite' ? (
        <TileLayer
          key="esri"
          className="tile-sat"
          attribution="Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics"
          url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          maxZoom={19}
        />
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
        onPick={onPick}
        onBackgroundClick={onBackgroundClick}
      />
      {onBoundsChange && <MapBoundsReporter onBoundsChange={onBoundsChange} />}
      <FlyTo target={flyTarget} />
      <FitSpotsOnce spots={spots} />
      <MapControls onLocate={onLocate} locating={locating} showLocate={!trashMode} />

      {spots.map((s) => {
        const pos =
          movingId === s.id && movingPos
            ? ([movingPos.lat, movingPos.lng] as [number, number])
            : ([s.lat, s.lng] as [number, number]);
        return (
          <Marker
            key={s.id}
            position={pos}
            icon={spotIcon(s, s.id === selectedId, restoredIds.has(s.id))}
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
      })}
    </MapContainer>
  );
}
