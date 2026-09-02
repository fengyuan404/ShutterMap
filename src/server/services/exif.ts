import exifr from 'exifr';
import type { PhotoExif } from '../../shared/types';

/**
 * EXIF 解析（§7.4）：只读拍摄参数用于展示与预填焦段。
 * 不读取、不存储照片 GPS（§1.3 非目标）；解析失败返回空对象，不阻塞上传。
 */
export interface ParsedExif {
  takenAt: string | null;
  exif: PhotoExif;
}

export async function parseExif(buf: Buffer): Promise<ParsedExif> {
  try {
    const r = await exifr.parse(buf, {
      pick: ['DateTimeOriginal', 'Make', 'Model', 'LensModel', 'FocalLength', 'FNumber', 'ExposureTime', 'ISO'],
    });
    if (!r) return { takenAt: null, exif: {} };

    const camera = [r.Make, r.Model].filter(Boolean).join(' ').trim() || undefined;
    const lens = typeof r.LensModel === 'string' && r.LensModel.trim() ? r.LensModel.trim() : undefined;
    const focal =
      typeof r.FocalLength === 'number' && Number.isFinite(r.FocalLength)
        ? Math.round(r.FocalLength)
        : undefined;
    const aperture =
      typeof r.FNumber === 'number' && Number.isFinite(r.FNumber) ? Math.round(r.FNumber * 10) / 10 : undefined;
    const iso = typeof r.ISO === 'number' ? Math.round(r.ISO) : undefined;

    return {
      takenAt: r.DateTimeOriginal instanceof Date ? r.DateTimeOriginal.toISOString() : null,
      exif: {
        camera,
        lens,
        focal,
        aperture,
        shutter: formatShutter(r.ExposureTime),
        iso,
      },
    };
  } catch {
    return { takenAt: null, exif: {} };
  }
}

function formatShutter(t: unknown): string | undefined {
  if (typeof t !== 'number' || !Number.isFinite(t) || t <= 0) return undefined;
  if (t >= 1) return `${Math.round(t * 10) / 10}s`;
  return `1/${Math.round(1 / t)}`;
}
