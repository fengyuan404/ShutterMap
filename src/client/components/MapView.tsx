import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { SpotDTO } from '../../shared/api';

export interface FlyTarget {
  lat: number;
  lng: number;
  zoom?: number;
  /** 变更序号：同坐标重复 flyTo 也能触发 */
  k: number;
}

export type BaseLayer = 'standard' | 'satellite';

interface MapViewProps {
  spots: SpotDTO[];
  selectedId: string | null;
  placing: boolean;
  layer: BaseLayer;
  flyTarget: FlyTarget | null;
  onSelect: (spot: SpotDTO) => void;
  onPick: (lat: number, lng: number) => void;
  onBackgroundClick: () => void;
  onMove: (id: string, lat: number, lng: number) => void;
}

const DEFAULT_CENTER: [number, number] = [39.909, 116.397]; // 天安门附近，作为空库默认视野

/** 朝向箭头标记：金色圆盘 + 旋转箭头；未记录朝向为中心圆点；选中态加取景环 */
function spotIcon(spot: SpotDTO, selected: boolean): L.DivIcon {
  const inner =
    spot.directionDeg != null
      ? `<svg viewBox="0 0 24 24" style="transform:rotate(${spot.directionDeg}deg)"><path d="M12 4.5l5.6 13-5.6-3.4-5.6 3.4z" fill="#0c0a09"/></svg>`
      : `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.6" fill="#0c0a09"/></svg>`;
  return L.divIcon({
    className: `spot-marker${selected ? ' is-selected' : ''}`,
    html: `<span class="spot-marker__disc">${inner}</span><span class="spot-marker__ring"></span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

/** 放置模式点击取点；非放置模式点击空白取消选中 */
function MapClickLayer({
  placing,
  onPick,
  onBackgroundClick,
}: {
  placing: boolean;
  onPick: (lat: number, lng: number) => void;
  onBackgroundClick: () => void;
}) {
  useMapEvents({
    click(e) {
      if (placing) onPick(e.latlng.lat, e.latlng.lng);
      else onBackgroundClick();
    },
  });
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

export default function MapView({
  spots,
  selectedId,
  placing,
  layer,
  flyTarget,
  onSelect,
  onPick,
  onBackgroundClick,
  onMove,
}: MapViewProps) {
  return (
    <MapContainer
      center={DEFAULT_CENTER}
      zoom={11}
      zoomControl={false}
      attributionControl
      className={`h-full w-full${placing ? ' placing' : ''}`}
    >
      {layer === 'standard' ? (
        <TileLayer
          className="tile-dim"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 贡献者'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />
      ) : (
        <TileLayer
          className="tile-sat"
          attribution="Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics"
          url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          maxZoom={19}
        />
      )}

      <MapClickLayer placing={placing} onPick={onPick} onBackgroundClick={onBackgroundClick} />
      <FlyTo target={flyTarget} />
      <FitSpotsOnce spots={spots} />

      {spots.map((s) => (
        <Marker
          key={s.id}
          position={[s.lat, s.lng]}
          icon={spotIcon(s, s.id === selectedId)}
          draggable={!placing}
          eventHandlers={{
            click: () => onSelect(s),
            dragend: (e) => {
              const p = (e.target as L.Marker).getLatLng();
              onMove(s.id, p.lat, p.lng);
            },
          }}
        />
      ))}
    </MapContainer>
  );
}
