import React, { useEffect } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

export interface PixelViewerFrameItem {
  label: string;
  dataUrl?: string;
  /** For atlas sprite sheets */
  atlasUrl?: string;
  atlasWidth?: number;
  rect?: { x: number; y: number; w: number; h: number };
  width: number;
  height: number;
}

interface PixelViewerModalProps {
  open: boolean;
  title: string;
  frames: PixelViewerFrameItem[];
  index: number;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
}

export const PixelViewerModal: React.FC<PixelViewerModalProps> = ({
  open,
  title,
  frames,
  index,
  onChangeIndex,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onChangeIndex((index - 1 + frames.length) % Math.max(1, frames.length));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onChangeIndex((index + 1) % Math.max(1, frames.length));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [frames.length, index, onChangeIndex, onClose, open]);

  if (!open || frames.length === 0) return null;
  const cur = frames[Math.max(0, Math.min(frames.length - 1, index))];

  const previewMax = 440;
  const scale = Math.min(previewMax / Math.max(1, cur.width), previewMax / Math.max(1, cur.height));
  const dispW = Math.max(32, Math.round(cur.width * scale));
  const dispH = Math.max(32, Math.round(cur.height * scale));

  const goPrev = () => onChangeIndex((index - 1 + frames.length) % frames.length);
  const goNext = () => onChangeIndex((index + 1) % frames.length);

  return (
    <div
      role="dialog"
      aria-label="像素帧查看窗口"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[700px] bg-[#14171d] border border-white/15 rounded-lg shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-2.5 bg-[#1b1f28] border-b border-white/10 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[13px] font-semibold text-white truncate">{title}</h3>
            <div className="text-[11px] text-slate-400 font-mono-num">
              {cur.label} · 帧 {index + 1} / {frames.length} · {cur.width}×{cur.height}px（按 ← / → 切换，Esc 退出）
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭查看窗口"
            className="w-7 h-7 rounded flex items-center justify-center text-slate-300 hover:bg-white/10 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pixel Canvas Body with Left / Right buttons */}
        <div className="relative p-6 flex items-center justify-center bg-[#0d0f13] min-h-[380px]">
          <button
            type="button"
            onClick={goPrev}
            aria-label="上一张像素图"
            className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#1e232e]/90 hover:bg-sky-500/30 border border-white/15 text-slate-100 flex items-center justify-center transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div
            className="sprite-checker border border-white/15 rounded flex items-center justify-center overflow-hidden shadow-inner"
            style={{ width: dispW, height: dispH }}
          >
            {cur.dataUrl ? (
              <img
                src={cur.dataUrl}
                alt={cur.label}
                style={{
                  width: dispW,
                  height: dispH,
                  imageRendering: 'pixelated',
                }}
                className="object-contain select-none"
              />
            ) : cur.atlasUrl && cur.rect ? (
              <div
                className="relative overflow-hidden"
                style={{ width: dispW, height: dispH }}
              >
                <img
                  src={cur.atlasUrl}
                  alt={cur.label}
                  style={{
                    position: 'absolute',
                    maxWidth: 'none',
                    width: (cur.atlasWidth ?? cur.rect.w) * scale,
                    left: -cur.rect.x * scale,
                    top: -cur.rect.y * scale,
                    imageRendering: 'pixelated',
                  }}
                />
              </div>
            ) : (
              <div className="text-xs text-slate-500">空帧</div>
            )}
          </div>

          <button
            type="button"
            onClick={goNext}
            aria-label="下一张像素图"
            className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#1e232e]/90 hover:bg-sky-500/30 border border-white/15 text-slate-100 flex items-center justify-center transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {/* Bottom strip indicator */}
        <div className="px-4 py-2 bg-[#181b23] border-t border-white/10 flex items-center gap-1.5 overflow-x-auto">
          {frames.map((f, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onChangeIndex(i)}
              className={`px-2 py-0.5 rounded text-[10px] font-mono-num shrink-0 border transition-colors ${
                i === index
                  ? 'bg-amber-400/90 border-amber-300 text-[#0d1016] font-bold'
                  : 'bg-[#12151c] border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              #{i + 1}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
