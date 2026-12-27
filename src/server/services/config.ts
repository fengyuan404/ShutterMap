/**
 * 运行时配置开关（AppConfigDTO）服务端解析。
 * 标准底图（OSM）默认本地显示、生产隐藏；可用 SHUTTERMAP_STANDARD_BASEMAP_ENABLED 显式覆盖。
 */
import type { AppDeps } from '../mappers';

export function getStandardBasemapEnabled(deps: AppDeps): boolean {
  return deps.standardBasemapEnabled ?? true;
}

/**
 * 解析标准底图开关（index.ts 启动时用）：
 * - 显式设置 SHUTTERMAP_STANDARD_BASEMAP_ENABLED=true/false 时以它为准；
 * - 未设置时默认 = NODE_ENV !== 'production'（本地 pnpm dev/start 非生产 → 显示；
 *   Docker 镜像设置 NODE_ENV=production → 生产默认隐藏标准底图，仅保留天地图/卫星）。
 */
export function resolveStandardBasemapEnabled(
  env: Record<string, string | undefined>,
): boolean {
  const raw = env.SHUTTERMAP_STANDARD_BASEMAP_ENABLED?.trim().toLowerCase();
  if (raw && raw.length > 0) return ['1', 'true', 'yes'].includes(raw);
  return env.NODE_ENV !== 'production';
}
