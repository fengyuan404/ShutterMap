import { useEffect, useRef, useState } from 'react';
import { searchPlaces } from '../lib/search';
import type { MapBounds } from '../lib/search';
import type { GeocodeResult } from '../../shared/api';

interface PlaceSearchProps {
  onPick: (result: GeocodeResult) => void;
  /** 取当前地图视野（供天地图视野内搜索 / 服务端偏置）；地图未就绪时可为 null */
  getMapBounds: () => MapBounds | null;
  /** 天地图搜索 base URL（服务端 /api/config 下发）；null = 未配 Key，直接走服务端代理 */
  tiandituSearchUrl: string | null;
}

/** 地名搜索（§7.8）：防抖 400ms，天地图视野内搜索 → 服务端代理回退；失败给"地图点选"兜底提示 */
export default function PlaceSearch({ onPick, getMapBounds, tiandituSearchUrl }: PlaceSearchProps) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const kw = q.trim();
    if (kw.length < 2) {
      setResults([]);
      setStatus('idle');
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    const timer = setTimeout(() => {
      // api 封装不支持 signal 透传到响应判断，这里仅作组件卸载保护
      searchPlaces({ q: kw, bounds: getMapBounds(), tiandituSearchUrl })
        .then((r) => {
          if (controller.signal.aborted) return;
          setResults(r);
          setStatus('done');
          setOpen(true);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setResults([]);
          setStatus('error');
          setOpen(true);
        });
    }, 400);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [q, tiandituSearchUrl, getMapBounds]);

  // 点击外部收起下拉
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const pick = (r: GeocodeResult) => {
    onPick(r);
    setOpen(false);
    setQ(r.name.split(' · ')[0] ?? r.name);
  };

  return (
    <div ref={boxRef} className="pointer-events-auto relative w-full max-w-[340px]">
      <div className="flex items-center gap-2 rounded-lg border border-line bg-panel/85 px-3 py-2 shadow-lg shadow-black/30 backdrop-blur">
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-fog" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
        </svg>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => results.length > 0 && setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && results.length > 0) pick(results[0]);
            if (e.key === 'Escape') setOpen(false);
          }}
          placeholder="搜索地名 / 地标，飞行定位"
          className="w-full bg-transparent text-sm text-chalk placeholder:text-fog/60 focus:outline-none"
          aria-label="地名搜索"
        />
        {status === 'loading' && (
          <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border border-line border-t-gold" />
        )}
      </div>

      {open && (status === 'error' || results.length > 0) && (
        <ul className="absolute inset-x-0 top-full z-10 mt-1.5 overflow-hidden rounded-lg border border-line bg-panel/95 shadow-xl shadow-black/40 backdrop-blur">
          {status === 'error' ? (
            <li className="px-3 py-2.5 text-xs leading-5 text-fog">
              搜索服务暂时不可用。可以直接在地图上点击位置建机位。
            </li>
          ) : (
            results.map((r) => (
              <li key={`${r.lat},${r.lng}`}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault(); // 避免 blur 先于 click
                    pick(r);
                  }}
                  className="block w-full px-3 py-2 text-left text-sm text-chalk transition-colors hover:bg-white/5"
                >
                <span className="line-clamp-1">{r.name}</span>
                <span className="font-mono text-[10px] text-fog">
                  {r.lat.toFixed(4)}, {r.lng.toFixed(4)}
                  {r.region && (
                    <span className="font-sans"> · {r.region}</span>
                  )}
                </span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
      {open && status === 'done' && results.length === 0 && (
        <ul className="absolute inset-x-0 top-full z-10 mt-1.5 overflow-hidden rounded-lg border border-line bg-panel/95 px-3 py-2.5 text-xs leading-5 text-fog shadow-xl shadow-black/40 backdrop-blur">
          没有找到相关地点，可换个说法，或直接在地图上点选。
        </ul>
      )}
    </div>
  );
}
