import { Hono } from 'hono';
import type { AppConfigDTO } from '../../shared/api';
import type { AppDeps } from '../mappers';

/**
 * GET /api/config：下发前端运行时配置（§7.1 约定：天地图 Key 只放服务端，
 * 瓦片 URL 模板由此下发）。未配置 Key 时返回 null 字段，前端隐藏天地图入口。
 */
export function configRoutes(deps: AppDeps) {
  const app = new Hono();

  app.get('/config', (c) => {
    const key = deps.tiandituKey;
    const body: AppConfigDTO =
      key == null
        ? { tiandituVecUrl: null, tiandituCvaUrl: null }
        : {
            // _w = 球面墨卡托切片（EPSG:3857），与 Leaflet 默认 CRS 及 OSM/Esri 一致；{s} 走 t0–t7 子域
            tiandituVecUrl: `https://t{s}.tianditu.gov.cn/DataServer?T=vec_w&x={x}&y={y}&l={z}&tk=${encodeURIComponent(key)}`,
            tiandituCvaUrl: `https://t{s}.tianditu.gov.cn/DataServer?T=cva_w&x={x}&y={y}&l={z}&tk=${encodeURIComponent(key)}`,
          };
    return c.json(body);
  });

  return app;
}
