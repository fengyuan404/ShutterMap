import { Hono } from 'hono';
import type { AppConfigDTO } from '../../shared/api';
import type { AppDeps } from '../mappers';
import { getEmailVerificationRequired } from '../services/auth';
import { getStandardBasemapEnabled } from '../services/config';

/**
 * GET /api/config：下发前端运行时配置（§7.1 约定：天地图 Key 只放服务端，
 * 瓦片 URL 模板由此下发）。未配置 Key 时返回 null 字段，前端隐藏天地图入口
 * （矢量底图档与卫星档影像源内的天地图影像项，§7.15）。Phase 1 起移除演示模式字段。
 */
export function configRoutes(deps: AppDeps) {
  const app = new Hono();

  app.get('/config', (c) => {
    const key = deps.tiandituKey;
    const emailVerificationRequired = getEmailVerificationRequired(deps);
    const standardBasemapEnabled = getStandardBasemapEnabled(deps);
    const body: AppConfigDTO =
      key == null
        ? {
            tiandituVecUrl: null,
            tiandituCvaUrl: null,
            tiandituImgUrl: null,
            tiandituCiaUrl: null,
            tiandituSearchUrl: null,
            emailVerificationRequired,
            standardBasemapEnabled,
          }
        : {
            // _w = 球面墨卡托切片（EPSG:3857），与 Leaflet 默认 CRS 及 OSM/Esri 一致；{s} 走 t0–t7 子域
            tiandituVecUrl: `https://t{s}.tianditu.gov.cn/DataServer?T=vec_w&x={x}&y={y}&l={z}&tk=${encodeURIComponent(key)}`,
            tiandituCvaUrl: `https://t{s}.tianditu.gov.cn/DataServer?T=cva_w&x={x}&y={y}&l={z}&tk=${encodeURIComponent(key)}`,
            // 卫星档影像源之一（§7.15）：img_w 影像底图 + cia_w 影像注记（注记配色适配影像底）
            tiandituImgUrl: `https://t{s}.tianditu.gov.cn/DataServer?T=img_w&x={x}&y={y}&l={z}&tk=${encodeURIComponent(key)}`,
            tiandituCiaUrl: `https://t{s}.tianditu.gov.cn/DataServer?T=cia_w&x={x}&y={y}&l={z}&tk=${encodeURIComponent(key)}`,
            // 搜索接口强制浏览器端访问（服务端调用 403），故下发 base URL 由浏览器直连
            tiandituSearchUrl: `https://api.tianditu.gov.cn/v2/search?type=query&tk=${encodeURIComponent(key)}`,
            emailVerificationRequired,
            standardBasemapEnabled,
          };
    return c.json(body);
  });

  return app;
}
