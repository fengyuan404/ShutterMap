import { useEffect, useState } from 'react';
import type { PhotoDTO, PhotoUpdateInput } from '../../shared/api';

const exifText = (p: PhotoDTO): string => {
  const e = p.exif;
  const parts = [
    e.camera,
    e.lens,
    e.focal != null ? `${e.focal}mm` : null,
    e.aperture != null ? `f/${e.aperture}` : null,
    e.shutter,
    e.iso != null ? `ISO ${e.iso}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : '无拍摄参数';
};

interface PhotoViewerProps {
  photo: PhotoDTO;
  onClose: () => void;
  onUpdate: (patch: PhotoUpdateInput) => void;
  onDelete: () => void;
  /** 共享机位只读：只看大图与 EXIF，不显示编辑/封面/删除 */
  readOnly?: boolean;
}

/** 样张大图浮层：说明编辑 / 设为封面 / 删除 + EXIF 数据窗 */
export default function PhotoViewer({ photo, onClose, onUpdate, onDelete, readOnly = false }: PhotoViewerProps) {
  const [caption, setCaption] = useState(photo.caption);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setCaption(photo.caption);
    setConfirming(false);
  }, [photo.id, photo.caption]);

  return (
    <div
      className="fixed inset-0 z-[1150] flex items-center justify-center bg-black/80 p-4 backdrop-blur-[2px]"
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="样张大图"
    >
      <div
        className="viewfinder flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl shadow-black/60"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <span className="vf-b" />
        <div className="flex min-h-0 flex-1 items-center justify-center bg-black/40">
          <img
            src={photo.fileWeb}
            alt={photo.caption || '样张'}
            className="max-h-[58vh] w-auto max-w-full object-contain"
          />
        </div>

        <div className="flex flex-col gap-3 p-4">
          {readOnly ? (
            photo.caption ? (
              <p className="text-sm text-chalk">{photo.caption}</p>
            ) : null
          ) : (
            <div className="flex items-center justify-between gap-3">
              <input
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={300}
                placeholder="补充说明（快门时机、构图思路…）"
                className="min-w-0 flex-1 rounded-md border border-line bg-white/[0.04] px-3 py-1.5 text-sm text-chalk placeholder:text-fog/50 focus:border-gold/60 focus:outline-none"
              />
              {caption !== photo.caption && (
                <button
                  type="button"
                  onClick={() => onUpdate({ caption })}
                  className="shrink-0 rounded-md bg-gold px-3 py-1.5 text-xs font-medium text-ink"
                >
                  保存说明
                </button>
              )}
            </div>
          )}

          <p className="font-mono text-[11px] leading-5 text-fog">
            {photo.takenAt && `${new Date(photo.takenAt).toLocaleString()} · `}
            {exifText(photo)}
            {photo.width != null && photo.height != null && ` · ${photo.width}×${photo.height}`}
          </p>

          <div className="flex items-center gap-2">
            {!readOnly && !photo.isCover && (
              <button
                type="button"
                onClick={() => onUpdate({ isCover: true })}
                className="rounded-md border border-line px-3 py-1.5 text-xs text-chalk transition-colors hover:border-gold/60 hover:text-gold"
              >
                设为封面
              </button>
            )}
            {photo.isCover && (
              <span className="rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-xs text-gold">
                封面样张
              </span>
            )}
            <div className="flex-1" />
            {!readOnly &&
              (confirming ? (
                <>
                  <button
                    type="button"
                    onClick={onDelete}
                    className="rounded-md bg-gold px-3 py-1.5 text-xs font-medium text-ink"
                  >
                    确认删除
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirming(false)}
                    className="rounded-md px-3 py-1.5 text-xs text-fog hover:text-chalk"
                  >
                    取消
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  className="rounded-md px-3 py-1.5 text-xs text-fog transition-colors hover:text-gold"
                >
                  删除
                </button>
              ))}
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-line px-3 py-1.5 text-xs text-chalk hover:border-fog/50"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
