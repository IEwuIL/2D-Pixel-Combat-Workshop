import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Film,
  Grid,
  Lock,
  Monitor,
  Move,
  Pause,
  Play,
  Plus,
  Save,
  Scissors,
  Trash2,
  Unlock,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AnimEditorCell, AnimEditorState, AnimEditorTrack } from '../types/project';
import {
  cropImageByRects,
  sliceSpriteSheetAuto,
  sliceSpriteSheetGrid,
} from '../core/spriteSlicer';
import { NumericInput } from './NumericInput';

interface AnimationEditorPanelProps {
  state: AnimEditorState;
  activeView: 'stage' | 'anim';
  onChangeView: (view: 'stage' | 'anim') => void;
  onChangeState: (next: AnimEditorState) => void;
  onSaveToAssets: (name: string, fps: number, cells: AnimEditorCell[]) => void;
  onToast: (msg: string, tone?: 'info' | 'error') => void;
}

function makeCelId(): string {
  return `acel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function makeBlankCell(): AnimEditorCell {
  return { id: makeCelId(), dataUrl: undefined, w: 0, h: 0, offsetX: 0, offsetY: 0 };
}

export function createDefaultAnimEditorState(): AnimEditorState {
  return {
    canvasWidth: 120,
    canvasHeight: 120,
    fps: 6,
    selectedTrackId: 'track_default',
    selectedFrameIndex: 0,
    tracks: [
      {
        id: 'track_default',
        name: '轨道1 (默认)',
        isDefault: true,
        visible: true,
        locked: false,
        opacity: 1,
        cells: [makeBlankCell()],
      },
    ],
  };
}

export const AnimationEditorPanel: React.FC<AnimationEditorPanelProps> = ({
  state,
  activeView,
  onChangeView,
  onChangeState,
  onSaveToAssets,
  onToast,
}) => {
  const [importMode, setImportMode] = useState<'overwrite' | 'append'>('overwrite');
  const [sliceMode, setSliceMode] = useState<'auto' | 'grid'>('auto');
  const [threshold, setThreshold] = useState<number>(8);
  const [mergeDistance, setMergeDistance] = useState<number>(12);
  const [gridCols, setGridCols] = useState<number>(4);
  const [gridRows, setGridRows] = useState<number>(1);

  const [zoom, setZoom] = useState<number>(3);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [moveToolActive, setMoveToolActive] = useState<boolean>(true);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [dragLayer, setDragLayer] = useState<{
    trackId: string;
    cellIdx: number;
    startClientX: number;
    startClientY: number;
    origOffsetX: number;
    origOffsetY: number;
  } | null>(null);

  const [lastSheetImg, setLastSheetImg] = useState<HTMLImageElement | null>(null);
  const [lastSheetName, setLastSheetName] = useState<string>('精灵表切片');
  const [slicedTray, setSlicedTray] = useState<Array<{ dataUrl: string; w: number; h: number }>>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);

  const defaultTrack = state.tracks[0];
  const frameCount = Math.max(1, defaultTrack?.cells.length ?? 1);
  const safeFrameIdx = Math.max(0, Math.min(frameCount - 1, state.selectedFrameIndex));

  // Keyboard 'M' toggles/activates move tool
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      if (active?.tagName === 'INPUT' || active?.tagName === 'TEXTAREA') return;
      if (e.key.toLowerCase() === 'm') {
        setMoveToolActive(true);
        onToast('已激活移动工具 (M)，可直接拖动当前图层（越界不裁切）');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onToast]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying || frameCount <= 1) return;
    const ms = Math.max(30, Math.round(1000 / Math.max(1, state.fps || 6)));
    const timer = window.setInterval(() => {
      onChangeState({
        ...state,
        selectedFrameIndex: (state.selectedFrameIndex + 1) % frameCount,
      });
    }, ms);
    return () => window.clearInterval(timer);
  }, [frameCount, isPlaying, onChangeState, state]);

  // Drag layer offset (never clips outside canvas!)
  useEffect(() => {
    if (!dragLayer) return;
    const onMove = (e: PointerEvent) => {
      const dx = Math.round((e.clientX - dragLayer.startClientX) / zoom);
      const dy = Math.round((e.clientY - dragLayer.startClientY) / zoom);
      const nextTracks = state.tracks.map((tr) => {
        if (tr.id !== dragLayer.trackId) return tr;
        return {
          ...tr,
          cells: tr.cells.map((c, idx) =>
            idx === dragLayer.cellIdx
              ? { ...c, offsetX: dragLayer.origOffsetX + dx, offsetY: dragLayer.origOffsetY + dy }
              : c
          ),
        };
      });
      onChangeState({ ...state, tracks: nextTracks });
    };
    const onUp = () => setDragLayer(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragLayer, onChangeState, state, zoom]);

  // Perform slicing on loaded image
  const runSliceOnImage = (
    img: HTMLImageElement,
    modeOverride?: 'auto' | 'grid',
    applyMode?: 'overwrite' | 'append' | 'tray_only'
  ) => {
    const mode = modeOverride ?? sliceMode;
    const cv = document.createElement('canvas');
    cv.width = img.naturalWidth;
    cv.height = img.naturalHeight;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const imgData = ctx.getImageData(0, 0, cv.width, cv.height);

    const rects =
      mode === 'auto'
        ? sliceSpriteSheetAuto(imgData.data, cv.width, cv.height, { threshold, mergeDistance })
        : sliceSpriteSheetGrid(cv.width, cv.height, {
            mode: 'counts',
            cols: gridCols,
            rows: gridRows,
          });

    if (rects.length === 0) {
      onToast('未检测到有效像素区域，请调小阈值或切换手动网格', 'error');
      return;
    }

    const cropped = cropImageByRects(img, rects);
    const tray = cropped.map((item) => ({
      dataUrl: item.dataUrl,
      w: item.rect.w,
      h: item.rect.h,
    }));
    setSlicedTray(tray);

    const maxW = Math.max(state.canvasWidth, ...tray.map((t) => t.w));
    const maxH = Math.max(state.canvasHeight, ...tray.map((t) => t.h));

    if (applyMode === 'tray_only') {
      onToast(`已重新切片：共 ${tray.length} 帧（可拖入任意轨道）`);
      return;
    }

    const targetApply = applyMode ?? importMode;
    const newCells: AnimEditorCell[] = tray.map((t) => ({
      id: makeCelId(),
      dataUrl: t.dataUrl,
      w: t.w,
      h: t.h,
      offsetX: Math.round((maxW - t.w) / 2),
      offsetY: Math.round((maxH - t.h) / 2),
    }));

    const curDefault = state.tracks[0];
    const hasExistingData = curDefault.cells.some((c) => Boolean(c.dataUrl));
    const nextDefaultCells =
      targetApply === 'overwrite' || !hasExistingData
        ? newCells
        : [...curDefault.cells, ...newCells];

    const targetLen = nextDefaultCells.length;
    const nextTracks = state.tracks.map((tr, idx) => {
      if (idx === 0) {
        return { ...tr, cells: nextDefaultCells };
      }
      // Keep secondary tracks aligned 1:1 with default track length
      const padded = [...tr.cells];
      while (padded.length < targetLen) padded.push(makeBlankCell());
      return { ...tr, cells: padded.slice(0, targetLen) };
    });

    onChangeState({
      ...state,
      canvasWidth: maxW,
      canvasHeight: maxH,
      selectedTrackId: nextTracks[0].id,
      selectedFrameIndex: targetApply === 'overwrite' ? 0 : Math.min(targetLen - 1, curDefault.cells.length),
      tracks: nextTracks,
    });
    onToast(
      `${targetApply === 'overwrite' ? '覆盖' : '增量'}导入成功：切片 ${newCells.length} 帧（当前默认轨道共 ${targetLen} 格）`
    );
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setLastSheetImg(img);
        setLastSheetName(file.name.replace(/\.[^.]+$/, ''));
        runSliceOnImage(img, sliceMode, importMode);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  // Add a new track (aligned 1:1 with default track cell count!)
  const handleAddTrack = () => {
    const nextNum = state.tracks.length + 1;
    const newId = `track_${Date.now().toString(36)}`;
    const newTrack: AnimEditorTrack = {
      id: newId,
      name: `轨道${nextNum}`,
      visible: true,
      locked: false,
      opacity: 1,
      cells: Array.from({ length: frameCount }, () => makeBlankCell()),
    };
    onChangeState({
      ...state,
      selectedTrackId: newId,
      tracks: [...state.tracks, newTrack],
    });
    onToast(`已新增「${newTrack.name}」，自动对齐 ${frameCount} 个格子`);
  };

  const handleDeleteTrack = (trackId: string) => {
    const tr = state.tracks.find((t) => t.id === trackId);
    if (!tr || tr.isDefault) {
      onToast('默认轨道1不允许删除', 'error');
      return;
    }
    const nextTracks = state.tracks.filter((t) => t.id !== trackId);
    onChangeState({
      ...state,
      selectedTrackId: state.selectedTrackId === trackId ? nextTracks[0].id : state.selectedTrackId,
      tracks: nextTracks,
    });
  };

  const handleDropImageToCell = (e: React.DragEvent, trackId: string, cellIdx: number) => {
    const raw = e.dataTransfer.getData('application/x-ffrs-frame-img');
    if (!raw) return;
    e.preventDefault();
    e.stopPropagation();
    const tr = state.tracks.find((t) => t.id === trackId);
    if (!tr || tr.locked) {
      onToast('该轨道已锁定，无法放入图片', 'error');
      return;
    }
    try {
      const payload = JSON.parse(raw) as { dataUrl: string; w: number; h: number };
      const nextTracks = state.tracks.map((t) => {
        if (t.id !== trackId) return t;
        return {
          ...t,
          cells: t.cells.map((c, idx) =>
            idx === cellIdx
              ? {
                  ...c,
                  dataUrl: payload.dataUrl,
                  w: payload.w,
                  h: payload.h,
                  offsetX: Math.round((state.canvasWidth - payload.w) / 2),
                  offsetY: Math.round((state.canvasHeight - payload.h) / 2),
                }
              : c
          ),
        };
      });
      onChangeState({
        ...state,
        selectedTrackId: trackId,
        selectedFrameIndex: cellIdx,
        tracks: nextTracks,
      });
    } catch {
      // ignore
    }
  };

  const selectedTrack = state.tracks.find((t) => t.id === state.selectedTrackId) ?? state.tracks[0];
  const selectedCell = selectedTrack?.cells[safeFrameIdx];

  const stackedVisibleLayers = useMemo(() => {
    // Draw from bottom track to top track so Track 1 sits behind Track 2+ (like Pixelorama)
    return state.tracks
      .map((tr) => ({ track: tr, cell: tr.cells[safeFrameIdx] }))
      .filter((item) => item.track.visible && item.cell?.dataUrl);
  }, [safeFrameIdx, state.tracks]);

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full min-h-0 bg-[#0b0d10]">
      {/* Shared Top Switcher Bar: 舞台 1280x720 <-> 动画编辑 */}
      <div className="flex items-center justify-between gap-2 px-3 py-1 bg-[#161920] border-b border-[#262b35] shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChangeView('stage')}
            className={`px-2.5 py-1 text-[11px] rounded flex items-center gap-1.5 transition-colors ${
              activeView === 'stage'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/50'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>舞台 1280×720</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeView('anim')}
            className={`px-2.5 py-1 text-[11px] rounded flex items-center gap-1.5 transition-colors ${
              activeView === 'anim'
                ? 'bg-amber-500/20 text-amber-200 border border-amber-400/50'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>动画编辑</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const filled = state.tracks[0]?.cells.filter((c) => c.dataUrl) ?? [];
              if (filled.length === 0) {
                onToast('默认轨道1为空，请先导入精灵表或拖入像素帧', 'error');
                return;
              }
              onSaveToAssets(lastSheetName, state.fps, state.tracks[0].cells);
            }}
            className="px-2 py-1 text-[11px] rounded bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-200 flex items-center gap-1"
            title="将默认轨道的切片帧保存到左侧资产库"
          >
            <Save className="w-3 h-3" />
            <span>存入资产库</span>
          </button>
        </div>
      </div>

      {/* Pixelorama-style Slicer & Tool Bar */}
      <div className="px-3 py-1.5 bg-[#12151c] border-b border-white/[0.08] flex flex-wrap items-center gap-2 text-[11px] shrink-0">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/webp,image/gif,image/*"
          className="hidden"
          onChange={handleFileSelected}
        />
        <select
          value={importMode}
          onChange={(e) => setImportMode(e.target.value as 'overwrite' | 'append')}
          className="px-1.5 py-1 rounded bg-[#0d0f13] border border-white/10 text-slate-200"
          title="选择导入模式：覆盖默认轨道或增量追加到末尾"
        >
          <option value="overwrite">覆盖导入</option>
          <option value="append">增量导入</option>
        </select>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium flex items-center gap-1"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>导入精灵表</span>
        </button>

        <div className="h-4 w-px bg-white/10" />

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSliceMode('auto')}
            className={`px-2 py-0.5 rounded flex items-center gap-1 ${
              sliceMode === 'auto' ? 'bg-amber-500/25 text-amber-200 border border-amber-400/50' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Scissors className="w-3 h-3" />
            <span>智能切片</span>
          </button>
          <button
            type="button"
            onClick={() => setSliceMode('grid')}
            className={`px-2 py-0.5 rounded flex items-center gap-1 ${
              sliceMode === 'grid' ? 'bg-amber-500/25 text-amber-200 border border-amber-400/50' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Grid className="w-3 h-3" />
            <span>手动网格</span>
          </button>
        </div>

        {sliceMode === 'auto' ? (
          <div className="flex items-center gap-2 text-slate-400">
            <label className="flex items-center gap-1">
              <span>阈值</span>
              <NumericInput
                value={threshold}
                min={1}
                max={256}
                step={2}
                decimals={0}
                allowNegative={false}
                ariaLabel="切片阈值"
                onCommit={(v) => setThreshold(v)}
                className="w-12 bg-[#0d0f13] border border-white/10 rounded px-1.5 py-0.5 font-mono-num text-slate-100"
              />
            </label>
            <label className="flex items-center gap-1">
              <span>合并距离</span>
              <NumericInput
                value={mergeDistance}
                min={0}
                max={128}
                step={2}
                decimals={0}
                allowNegative={false}
                ariaLabel="切片合并距离"
                onCommit={(v) => setMergeDistance(v)}
                className="w-12 bg-[#0d0f13] border border-white/10 rounded px-1.5 py-0.5 font-mono-num text-slate-100"
              />
            </label>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-slate-400">
            <label className="flex items-center gap-1">
              <span>列</span>
              <NumericInput
                value={gridCols}
                min={1}
                max={64}
                step={1}
                decimals={0}
                allowNegative={false}
                ariaLabel="网格列数"
                onCommit={(v) => setGridCols(v)}
                className="w-10 bg-[#0d0f13] border border-white/10 rounded px-1.5 py-0.5 font-mono-num text-slate-100"
              />
            </label>
            <label className="flex items-center gap-1">
              <span>行</span>
              <NumericInput
                value={gridRows}
                min={1}
                max={64}
                step={1}
                decimals={0}
                allowNegative={false}
                ariaLabel="网格行数"
                onCommit={(v) => setGridRows(v)}
                className="w-10 bg-[#0d0f13] border border-white/10 rounded px-1.5 py-0.5 font-mono-num text-slate-100"
              />
            </label>
          </div>
        )}

        {lastSheetImg && (
          <button
            type="button"
            onClick={() => runSliceOnImage(lastSheetImg, sliceMode, 'overwrite')}
            className="px-2 py-0.5 rounded bg-[#232834] hover:bg-[#31384a] text-sky-300"
          >
            重切应用
          </button>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMoveToolActive(true)}
            title="移动图层 (M)：可拖动当前图层，越界不裁切"
            className={`px-1.5 py-0.5 rounded flex items-center gap-1 ${
              moveToolActive ? 'bg-sky-500/20 text-sky-200 border border-sky-400/50' : 'text-slate-400'
            }`}
          >
            <Move className="w-3 h-3" />
            <span>M</span>
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
            className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:bg-white/10"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono-num text-slate-300 w-10 text-center">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(8, z + 0.5))}
            className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:bg-white/10"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Checkerboard Multi-Layer Canvas (overflow-visible layers — never clips outside bounds!) */}
      <div
        ref={canvasBoxRef}
        className="flex-1 min-h-0 overflow-auto bg-[#1b1d24] flex items-center justify-center relative"
      >
        <div
          className="relative sprite-checker border border-white/25 shadow-2xl overflow-visible"
          style={{
            width: state.canvasWidth * zoom,
            height: state.canvasHeight * zoom,
          }}
        >
          {/* Canvas size header label */}
          <div className="absolute -top-5 left-0 text-[10px] font-mono-num text-slate-400 whitespace-nowrap pointer-events-none">
            [{state.canvasWidth}×{state.canvasHeight}] · 帧 {safeFrameIdx + 1}/{frameCount}
            {selectedCell?.dataUrl ? ` · 偏移 (${selectedCell.offsetX}, ${selectedCell.offsetY})` : ''}
          </div>

          {stackedVisibleLayers.map(({ track, cell }) => {
            const isSel = track.id === state.selectedTrackId;
            return (
              <div
                key={track.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onChangeState({ ...state, selectedTrackId: track.id });
                  if (!track.locked && moveToolActive) {
                    setDragLayer({
                      trackId: track.id,
                      cellIdx: safeFrameIdx,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origOffsetX: cell.offsetX,
                      origOffsetY: cell.offsetY,
                    });
                  }
                }}
                title={`${track.name}（拖动可移动位置，移出画布外不裁切）`}
                style={{
                  position: 'absolute',
                  left: cell.offsetX * zoom,
                  top: cell.offsetY * zoom,
                  width: Math.max(4, cell.w * zoom),
                  height: Math.max(4, cell.h * zoom),
                  opacity: track.opacity,
                }}
                className={`${
                  track.locked ? 'cursor-not-allowed' : 'cursor-move'
                } ${isSel ? 'ring-2 ring-sky-400 z-10' : 'hover:ring-1 hover:ring-sky-400/50'}`}
              >
                <img
                  src={cell.dataUrl}
                  alt={track.name}
                  draggable={false}
                  style={{ imageRendering: 'pixelated' }}
                  className="w-full h-full pointer-events-none select-none"
                />
                {isSel && (
                  <div className="pointer-events-none absolute -top-4 left-0 text-[9px] font-mono-num text-sky-300 bg-[#0b1220]/85 px-1 rounded whitespace-nowrap">
                    {track.name} {cell.w}×{cell.h}px
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Sliced Tray (when user has sliced images, allow dragging onto any track cell) */}
      {slicedTray.length > 0 && (
        <div className="px-3 py-1 bg-[#141720] border-t border-white/[0.08] flex items-center gap-1.5 overflow-x-auto shrink-0">
          <span className="text-[10px] text-slate-400 shrink-0">切片帧（可拖入轨道格子）:</span>
          {slicedTray.map((item, idx) => (
            <div
              key={idx}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(
                  'application/x-ffrs-frame-img',
                  JSON.stringify({ dataUrl: item.dataUrl, w: item.w, h: item.h, label: `切片#${idx}` })
                );
                e.dataTransfer.effectAllowed = 'copy';
              }}
              title={`切片 #${idx + 1} (${item.w}×${item.h}) — 拖到下方任意轨道的任意格子`}
              className="w-8 h-8 sprite-checker rounded border border-white/15 hover:border-amber-400 shrink-0 cursor-grab flex items-center justify-center"
            >
              <img
                src={item.dataUrl}
                alt={`slice_${idx}`}
                style={{ imageRendering: 'pixelated' }}
                className="max-w-full max-h-full pointer-events-none"
              />
            </div>
          ))}
        </div>
      )}

      {/* Pixelorama-style Multi-Track Timeline */}
      <div className="h-[196px] bg-[#14171d] border-t border-white/10 flex flex-col shrink-0 select-none">
        {/* Track Header Toolbar (Normal + Plus Add Track + Play FPS) */}
        <div className="h-[34px] px-2.5 bg-[#1b1f29] border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-[#101319] border border-white/10 text-[11px] text-slate-200">
              Normal
            </span>
            <button
              type="button"
              onClick={handleAddTrack}
              title="新增轨道（自动对齐默认轨道的格子数）"
              className="px-1.5 py-0.5 rounded bg-sky-600/25 hover:bg-sky-600/45 border border-sky-400/40 text-sky-200 text-[11px] flex items-center gap-0.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>轨道</span>
            </button>
            <button
              type="button"
              onClick={() => {
                // Append 1 blank column across all tracks
                const nextTracks = state.tracks.map((tr) => ({
                  ...tr,
                  cells: [...tr.cells, makeBlankCell()],
                }));
                onChangeState({ ...state, tracks: nextTracks });
              }}
              className="px-1.5 py-0.5 rounded bg-[#232834] hover:bg-[#31384a] text-slate-200 text-[10px]"
              title="所有轨道末尾追加 1 个空格"
            >
              +1格
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            <label className="flex items-center gap-1 text-slate-400">
              <span>不透明度</span>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={selectedTrack?.opacity ?? 1}
                onChange={(e) => {
                  const op = Number(e.target.value);
                  onChangeState({
                    ...state,
                    tracks: state.tracks.map((tr) =>
                      tr.id === selectedTrack?.id ? { ...tr, opacity: op } : tr
                    ),
                  });
                }}
                className="w-16 accent-sky-400"
              />
            </label>
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="px-2 py-0.5 rounded bg-sky-500 hover:bg-sky-400 text-[#09111a] font-medium flex items-center gap-1"
            >
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{isPlaying ? '暂停' : '播放'}</span>
            </button>
            <select
              value={state.fps}
              onChange={(e) => onChangeState({ ...state, fps: Number(e.target.value) || 6 })}
              className="px-1 py-0.5 rounded bg-[#0d0f13] border border-white/10 text-amber-300 font-mono-num text-[10px]"
            >
              {[4, 6, 12, 24, 30].map((v) => (
                <option key={v} value={v}>
                  {v} FPS
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Track Matrix */}
        <div className="flex-1 min-h-0 overflow-auto">
          <div className="min-w-max">
            {/* Column number header */}
            <div className="flex border-b border-white/[0.06] bg-[#171a22] sticky top-0 z-10">
              <div className="w-[184px] shrink-0 px-2.5 py-1 text-[10px] text-slate-500 border-r border-white/[0.08]">
                图层轨道（双击改名）
              </div>
              {Array.from({ length: frameCount }, (_, ci) => (
                <button
                  key={ci}
                  type="button"
                  onClick={() => onChangeState({ ...state, selectedFrameIndex: ci })}
                  className={`w-[44px] py-1 text-[10px] font-mono-num border-r border-white/[0.06] shrink-0 ${
                    ci === safeFrameIdx
                      ? 'bg-amber-400/90 text-[#10141c] font-bold'
                      : 'text-slate-400 hover:bg-white/5'
                  }`}
                >
                  {ci + 1}
                </button>
              ))}
            </div>

            {/* Track Rows (render top-down in reverse or natural: Track 2+ above Track 1 so visual stacking matches Pixelorama!) */}
            {[...state.tracks].reverse().map((track) => {
              const isSelTrack = track.id === state.selectedTrackId;
              return (
                <div
                  key={track.id}
                  onClick={() => onChangeState({ ...state, selectedTrackId: track.id })}
                  className={`flex border-b border-white/[0.06] ${
                    isSelTrack ? 'bg-sky-500/[0.08]' : 'hover:bg-white/[0.02]'
                  }`}
                >
                  {/* Track Header */}
                  <div className="w-[184px] shrink-0 px-1.5 py-1 border-r border-white/[0.08] flex items-center justify-between gap-1">
                    <div className="flex items-center gap-0.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onChangeState({
                            ...state,
                            tracks: state.tracks.map((t) =>
                              t.id === track.id ? { ...t, visible: !t.visible } : t
                            ),
                          });
                        }}
                        className={`p-1 rounded hover:bg-white/10 ${
                          track.visible ? 'text-slate-300' : 'text-slate-600'
                        }`}
                      >
                        {track.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onChangeState({
                            ...state,
                            tracks: state.tracks.map((t) =>
                              t.id === track.id ? { ...t, locked: !t.locked } : t
                            ),
                          });
                        }}
                        className={`p-1 rounded hover:bg-white/10 ${
                          track.locked ? 'text-amber-400' : 'text-slate-500'
                        }`}
                      >
                        {track.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      </button>

                      {editingTrackId === track.id ? (
                        <input
                          type="text"
                          autoFocus
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => {
                            const name = renameDraft.trim() || track.name;
                            onChangeState({
                              ...state,
                              tracks: state.tracks.map((t) => (t.id === track.id ? { ...t, name } : t)),
                            });
                            setEditingTrackId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            if (e.key === 'Escape') setEditingTrackId(null);
                          }}
                          className="w-full px-1 py-0.5 text-[11px] bg-[#0b0d12] border border-sky-400 rounded text-white outline-none"
                        />
                      ) : (
                        <span
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setEditingTrackId(track.id);
                            setRenameDraft(track.name);
                          }}
                          title="双击自定义轨道名称"
                          className="text-[11px] text-slate-200 truncate cursor-text px-0.5"
                        >
                          {track.name}
                        </span>
                      )}
                    </div>

                    {!track.isDefault && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteTrack(track.id);
                        }}
                        title="删除此轨道"
                        className="p-1 rounded hover:bg-rose-500/20 text-slate-500 hover:text-rose-300 shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {/* Cells aligned 1:1 with Default Track */}
                  {Array.from({ length: frameCount }, (_, ci) => {
                    const cel = track.cells[ci];
                    const isActive = ci === safeFrameIdx;
                    return (
                      <div
                        key={ci}
                        onClick={(e) => {
                          e.stopPropagation();
                          onChangeState({
                            ...state,
                            selectedTrackId: track.id,
                            selectedFrameIndex: ci,
                          });
                        }}
                        onDragOver={(e) => {
                          if (Array.from(e.dataTransfer.types).includes('application/x-ffrs-frame-img')) {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'copy';
                          }
                        }}
                        onDrop={(e) => handleDropImageToCell(e, track.id, ci)}
                        title={`${track.name} · 格${ci + 1}（可拖入切片图片或资产帧）`}
                        className={`w-[44px] h-[44px] shrink-0 border-r border-white/[0.06] flex items-center justify-center p-1 cursor-pointer transition-colors ${
                          isActive && isSelTrack
                            ? 'bg-amber-400/25 ring-2 ring-inset ring-amber-400'
                            : isActive
                              ? 'bg-sky-400/15 ring-1 ring-inset ring-sky-400/60'
                              : 'hover:bg-white/5'
                        }`}
                      >
                        {cel?.dataUrl ? (
                          <div className="w-full h-full sprite-checker rounded-sm overflow-hidden flex items-center justify-center border border-white/10">
                            <img
                              src={cel.dataUrl}
                              alt=""
                              style={{ imageRendering: 'pixelated' }}
                              className="max-w-full max-h-full pointer-events-none"
                            />
                          </div>
                        ) : (
                          <div className="w-1.5 h-1.5 rounded-full bg-white/10" />
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
