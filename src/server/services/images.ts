import sharp from 'sharp';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';

/** 三档压缩管线（§7.4）：originals 原样（可关）/ web ≤2048 / thumbs ≤480，长边内切 */
export const KEEP_ORIGINALS = process.env.SHUTTERMAP_KEEP_ORIGINALS !== 'false';

const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif']);
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export class UnsupportedImageError extends Error {}

export function isAllowedFilename(name: string): boolean {
  return ALLOWED_EXT.has(path.extname(name).toLowerCase());
}

export interface StoredPhoto {
  /** 相对 media 根（不含档位段），如 202609/ab12cd34.jpg；未保留原图为 null */
  fileOriginal: string | null;
  fileWeb: string;
  fileThumb: string;
  /** web 档的像素尺寸 */
  width: number | null;
  height: number | null;
}

/**
 * 生成 web/thumb 两档（Phase 2 起 `.withMetadata()` 保留 EXIF/GPS 等元数据——组内共享只给
 * 压缩图但要求保留 GPS/EXIF；原图仍仅所有者可读）。解码失败抛 UnsupportedImageError。
 */
async function renderWebThumb(buf: Buffer): Promise<{ webBuf: Buffer; thumbBuf: Buffer }> {
  const resizeOpts = { width: 2048, height: 2048, fit: 'inside' as const, withoutEnlargement: true };
  try {
    const webBuf = await sharp(buf, { failOn: 'none' })
      .rotate()
      .resize(resizeOpts)
      .webp({ quality: 80 })
      .withMetadata()
      .toBuffer();
    const thumbBuf = await sharp(buf, { failOn: 'none' })
      .rotate()
      .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 75 })
      .withMetadata()
      .toBuffer();
    return { webBuf, thumbBuf };
  } catch {
    throw new UnsupportedImageError(
      '图片解码失败：该格式可能不受支持（如 HEIC），建议转换为 JPG/WebP 后重试',
    );
  }
}

/** 处理并落盘一张样张；解码失败（如无 HEVC 解码器的 HEIC）抛 UnsupportedImageError */
export async function storePhoto(
  mediaDir: string,
  id: string,
  buf: Buffer,
  originalName: string,
): Promise<StoredPhoto> {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;

  const { webBuf, thumbBuf } = await renderWebThumb(buf);
  const meta = await sharp(webBuf).metadata();

  await mkdir(path.join(mediaDir, 'web', ym), { recursive: true });
  await mkdir(path.join(mediaDir, 'thumbs', ym), { recursive: true });
  await writeFile(path.join(mediaDir, 'web', ym, `${id}.webp`), webBuf);
  await writeFile(path.join(mediaDir, 'thumbs', ym, `${id}.webp`), thumbBuf);

  let fileOriginal: string | null = null;
  if (KEEP_ORIGINALS) {
    const ext = path.extname(originalName).toLowerCase() || '.jpg';
    await mkdir(path.join(mediaDir, 'originals', ym), { recursive: true });
    await writeFile(path.join(mediaDir, 'originals', ym, `${id}${ext}`), buf);
    fileOriginal = `${ym}/${id}${ext}`;
  }

  return {
    fileOriginal,
    fileWeb: `${ym}/${id}.webp`,
    fileThumb: `${ym}/${id}.webp`,
    width: meta.width ?? null,
    height: meta.height ?? null,
  };
}

/**
 * 备份导入专用：原图原始字节落盘（不重压缩，保留 EXIF/GPS）；web/thumb 从原图（或仅有 web 时
 * 从 web）重新生成。若只有 web 则 fileOriginal 为 null。
 */
export async function storeImportedPhoto(
  mediaDir: string,
  id: string,
  original: { buf: Buffer; ext: string } | null,
  web: Buffer | null,
): Promise<StoredPhoto> {
  const source = original?.buf ?? web;
  if (!source) throw new UnsupportedImageError('备份中的照片缺少可用的图片文件');
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;

  const { webBuf, thumbBuf } = await renderWebThumb(source);
  const meta = await sharp(webBuf).metadata();

  await mkdir(path.join(mediaDir, 'web', ym), { recursive: true });
  await mkdir(path.join(mediaDir, 'thumbs', ym), { recursive: true });
  await writeFile(path.join(mediaDir, 'web', ym, `${id}.webp`), webBuf);
  await writeFile(path.join(mediaDir, 'thumbs', ym, `${id}.webp`), thumbBuf);

  let fileOriginal: string | null = null;
  if (original && KEEP_ORIGINALS) {
    const rawExt = original.ext.toLowerCase();
    const ext = ALLOWED_EXT.has(rawExt) ? rawExt : '.jpg';
    await mkdir(path.join(mediaDir, 'originals', ym), { recursive: true });
    await writeFile(path.join(mediaDir, 'originals', ym, `${id}${ext}`), original.buf);
    fileOriginal = `${ym}/${id}${ext}`;
  }

  return {
    fileOriginal,
    fileWeb: `${ym}/${id}.webp`,
    fileThumb: `${ym}/${id}.webp`,
    width: meta.width ?? null,
    height: meta.height ?? null,
  };
}
