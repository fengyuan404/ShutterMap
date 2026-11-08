import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SpotDTO } from '../../shared/api';
import { wgs84ToGcj02 } from '../../shared/gcj02';
import type { VisitStatus } from '../../shared/types';
import { buildZip, readZip, type ZipEntry } from './zip';

/**
 * 高德「地图标记」批量导入导出（§7.14）：wia.amap.com（PC 端）上传，
 * 手机在高德 App 内「地图标记」小程序查看/导航。
 *
 * 官方要求「必须用原模板上传」——CSV 实测被拒（2026-10），故产出方式为：
 * 读取 assets/amap-template.xlsx（官方模板原件），仅替换「标记位置」sheet
 * 的数据行（inlineStr 单元格，与模板示例同构），其余 sheet/样式/图片字节原样保留，
 * 再用自研 zip 重新打包。模板改版时到 wia.amap.com 批量导入页重新下载并替换该文件。
 *
 * 「标记位置」9 列：名称/*经度/*纬度/*地址/颜色/图标(外轮廓)/图标(填充物)/描述/文件夹。
 * 坐标为 GCJ-02（官方模板导入说明明文），由 shared/gcj02 在输出端转换。
 */
const TEMPLATE_PATH = fileURLToPath(new URL('../assets/amap-template.xlsx', import.meta.url));
const SHEET1 = 'xl/worksheets/sheet1.xml';
const COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'] as const;

/** 高德各列字数上限（官方导入说明） */
export const AMAP_NAME_MAX = 40;
export const AMAP_DESC_MAX = 600;
export const AMAP_DEFAULT_FOLDER = 'ShutterMap';

const DIR_NAMES = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'] as const;
const STATUS_CN: Record<VisitStatus, string> = {
  unvisited: '未去',
  visited: '去过未出片',
  shot: '已出片',
};
/** 颜色列填高德系统色序号（颜色说明 sheet）：1 蓝 / 3 青 / 5 金——与项目徽标语义一致 */
const STATUS_COLOR: Record<VisitStatus, string> = {
  unvisited: '1',
  visited: '3',
  shot: '5',
};

const escapeXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const dirText = (d: number): string => `${DIR_NAMES[Math.round(d / 45) % 8]}${Math.round(d)}°`;

const focalText = (min: number | null, max: number | null): string | null => {
  if (min == null && max == null) return null;
  if (min != null && min === max) return `${min}mm`;
  return `${min ?? '?'}-${max ?? '?'}mm`;
};

/** 描述列：区域/探索前缀（§7.16/§7.17）；朝向/焦段/状态/标签/备注拼为一段文字（600 字截断；备注换行替换为「；」） */
export function amapDescription(spot: SpotDTO): string {
  const parts: string[] = [];
  if (spot.kind === 'area') parts.push('【区域】');
  if (spot.isExplore) parts.push('【探索】');
  if (spot.directionsDeg.length > 0) {
    parts.push('朝向：' + spot.directionsDeg.map(dirText).join('/'));
  }
  const focal = focalText(spot.focalMin, spot.focalMax);
  if (focal) parts.push('焦段：' + focal);
  parts.push('状态：' + STATUS_CN[spot.visitStatus]);
  if (spot.tags.length > 0) parts.push('标签：' + spot.tags.join('、'));
  if (spot.notes) parts.push('备注：' + spot.notes.replace(/\r?\n/g, '；'));
  const desc = parts.join('；');
  return desc.length > AMAP_DESC_MAX ? desc.slice(0, AMAP_DESC_MAX - 1) + '…' : desc;
}

/** SpotDTO → 高德模板一行 9 列（顺序与模板表头一致） */
export function amapRows(spots: SpotDTO[], folder: string): string[][] {
  return spots.map((s) => {
    const g = wgs84ToGcj02(s.lat, s.lng);
    // 空名兜底按类型称呼（§7.16）：区域不是"机位"
    const name = (s.name || (s.kind === 'area' ? '未命名区域' : '未命名机位')).slice(0, AMAP_NAME_MAX);
    return [
      name,
      g.lng.toFixed(6),
      g.lat.toFixed(6),
      '', // 地址：有经纬度可空（官方说明：优先按经纬度匹配）
      STATUS_COLOR[s.visitStatus],
      '',
      '',
      amapDescription(s),
      folder,
    ];
  });
}

/** 在模板字节上替换数据行：删示例行（r≥2），插入机位行；其余条目字节原样保留 */
export function fillAmapTemplate(template: Buffer, rows: string[][]): Buffer {
  const entries: ZipEntry[] = readZip(template).map((e) => {
    if (e.name !== SHEET1) return e;
    const xml = e.data.toString('utf8');
    const sdEnd = xml.indexOf('</sheetData>');
    if (sdEnd < 0) throw new Error('amap 模板异常：sheet1 无 sheetData');
    const row2 = xml.indexOf('<row r="2"');
    const head = xml.slice(0, row2 >= 0 ? row2 : sdEnd);
    const rowsXml = rows
      .map(
        (cells, i) =>
          `<row r="${i + 2}">` +
          cells
            .map((v, j) => `<c r="${COLS[j]}${i + 2}" t="inlineStr"><is><t>${escapeXml(v)}</t></is></c>`)
            .join('') +
          `</row>`,
      )
      .join('');
    return { name: e.name, data: Buffer.from(head + rowsXml + xml.slice(sdEnd), 'utf8') };
  });
  return buildZip(entries);
}

let templateCache: Buffer | null = null;
function loadTemplate(): Buffer {
  if (!templateCache) templateCache = readFileSync(TEMPLATE_PATH);
  return templateCache;
}

/** 完整导出：机位集合 + 文件夹名 → 可上传 wia.amap.com 的 xlsx 字节 */
export function buildAmapXlsx(spots: SpotDTO[], folder: string): Buffer {
  return fillAmapTemplate(loadTemplate(), amapRows(spots, folder));
}
