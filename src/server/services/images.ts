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

/** 处理并落盘一张样张；解码失败（如无 HEVC 解码器的 HEIC）抛 UnsupportedImageError */
export async function storePhoto(
  mediaDir: string,
  id: string,
  buf: Buffer,
  originalName: string,
): Promise<StoredPhoto> {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;

  const resizeOpts = { width: 2048, height: 2048, fit: 'inside' as const, withoutEnlargement: true };
  let webBuf: Buffer;
  let thumbBuf: Buffer;
  try {
    webBuf = await sharp(buf, { failOn: 'none' })
      .rotate()
      .resize(resizeOpts)
      .webp({ quality: 80 })
      .toBuffer();
    thumbBuf = await sharp(buf, { failOn: 'none' })
      .rotate()
      .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 75 })
      .toBuffer();
  } catch (err) {
    throw new UnsupportedImageError(
      '图片解码失败：该格式可能不受支持（如 HEIC），建议转换为 JPG/WebP 后重试',
    );
  }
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
