import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Flag,
  Lock,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Trash2,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ClipFrameCell,
  EvaluatedStageFrame,
  TimelineClip,
  WorkshopProject,
} from '../types/project';
import { clamp, formatTimecode, round4, snapTimeToFrame } from '../core/evaluator';
import { normalizeActionCells } from '../core/timeModel';

export interface SelectedCellRef {
  clipId: string;
  cellIndex: number;
}

export interface ActionDropPayload {
  assetId: string;
  actionName: string;
  isFx?: boolean;
  asProjectile?: boolean;
}

interface TimelinePanelProps {
  project: WorkshopProject;
  frame: EvaluatedStageFrame;
  height: number;
  currentTime: number;
  isPlaying: boolean;
  snapEnabled: boolean;
  loopRange: { t0: number; t1: number } | null;
  selectedObjectId: string | null;
  selectedFxId: string | null;
  selectedClipId: string | null;
  selectedClipIds: string[];
  selectedCells: SelectedCellRef[];
  selectedEventId: string | null;
  canUndo: boolean;
  onSeek: (t: number) => void;
  onTogglePlay: () => void;
  onStepFrame: (delta: number) => void;
  onToggleSnap: () => void;
  onChangePreviewFps: (fps: number) => void;
  onSelectObject: (id: string | null) => void;
  onToggleObjectVisible: (id: string) => void;
  onToggleObjectLock: (id: string) => void;
  onDeleteObject: (id: string) => void;
  onSelectFx: (id: string | null) => void;
  onSelectClip: (clipId: string | null, objectId?: string) => void;
  onSetSelectedClipIds: (ids: string[]) => void;
  onSetSelectedCells: (cells: SelectedCellRef[]) => void;
  onSelectEvent: (evId: string | null) => void;
  onMoveClip: (clipId: string, newT0: number, newT1: number, commit: boolean) => void;
  onMoveFxTiming: (fxId: string, newT0: number, newT1: number, commit: boolean) => void;
  onMovePosKeyframe: (objId: string, keyIndex: number, newT: number, commit: boolean) => void;
  onAddEventAtCurrent: () => void;
  onCopySelection: () => void;
  onPasteSelection: () => void;
  onDeleteSelection: () => void;
  onSelectAllClips: () => void;
  onUndo: () => void;
  onDropActionToTimeline: (
    payload: ActionDropPayload,
    objectIdHint: string | null,
    dropTimeS: number
  ) => void;
  clipboardHint: string | null;
}

type DragOp =
  | { kind: 'scrub' }
  | { kind: 'clip_move'; id: string; origT0: number; origT1: number; startX: number }
  | { kind: 'fx_move'; id: string; origT0: number; origT1: number; startX: number }
  | { kind: 'fx_left'; id: string; origT0: number; origT1: number; startX: number }
  | { kind: 'fx_right'; id: string; origT0: number; origT1: number; startX: number }
  | { kind: 'kf_move'; objId: string; keyIndex: number; origT: number; startX: number };

interface MarqueeBox {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

const EVENT_COLORS: Record<string, string> = {
  hit: '#f59e0b',
  hurt: '#ef4444',
  death: '#b91c1c',
  fx_trigger: '#38bdf8',
  camera_shake: '#a78bfa',
  hitstop: '#f97316',
  flash: '#e2e8f0',
  note: '#94a3b8',
};

const LABEL_COL_W = 216;
const RULER_H = 28;
const EVENT_LANE_H = 56;
const OBJ_ROW_H = 50;
const FX_ROW_H = 34;

function getClipCells(project: WorkshopProject, clip: TimelineClip): ClipFrameCell[] {
  if (Array.isArray(clip.cells) && clip.cells.length > 0) {
    return clip.cells;
  }
  const obj = project.objects.find((o) => o.id === clip.object);
  const act = obj ? project.assets[obj.asset]?.actions[clip.action] : undefined;
  return normalizeActionCells(act);
}

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  project,
  frame,
  height,
  currentTime,
  isPlaying,
  snapEnabled,
  loopRange,
  selectedObjectId,
  selectedFxId,
  selectedClipId,
  selectedClipIds,
  selectedCells,
  selectedEventId,
  canUndo,
  onSeek,
  onTogglePlay,
  onStepFrame,
  onToggleSnap,
  onChangePreviewFps,
  onSelectObject,
  onToggleObjectVisible,
  onToggleObjectLock,
  onDeleteObject,
  onSelectFx,
  onSelectClip,
  onSetSelectedClipIds,
  onSetSelectedCells,
  onSelectEvent,
  onMoveClip,
  onMoveFxTiming,
  onMovePosKeyframe,
  onAddEventAtCurrent,
  onCopySelection,
  onPasteSelection,
  onDeleteSelection,
  onSelectAllClips,
  onUndo,
  onDropActionToTimeline,
  clipboardHint,
}) => {
  const [zoom, setZoom] = useState<number>(140);
  const [dragOp, setDragOp] = useState<DragOp | null>(null);
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [dropHoverObjId, setDropHoverObjId] = useState<string | null | undefined>(undefined);
  const [dropHoverTime, setDropHoverTime] = useState<number | null>(null);
  const [anchorCell, setAnchorCell] = useState<SelectedCellRef | null>(null);

  const rootRef = useRef<HTMLElement | null>(null);
  const laneScrollRef = useRef<HTMLDivElement | null>(null);
  const laneContentRef = useRef<HTMLDivElement | null>(null);

  const duration = Math.max(2, project.stage.duration);
  const totalWidth = Math.max(960, Math.ceil((duration + 2) * zoom));
  const fps = project.stage.fps || 30;

  const snapIfNeeded = useCallback(
    (t: number) => (snapEnabled ? snapTimeToFrame(t, fps) : round4(t)),
    [snapEnabled, fps]
  );

  const activeObj = selectedObjectId
    ? frame.objects.find((o) => o.id === selectedObjectId)
    : frame.objects[0];

  const placedEvents = useMemo(() => {
    const sorted = [...project.events].sort((a, b) => a.t - b.t);
    const rowLastRight = [-Infinity, -Infinity];
    return sorted.map((ev) => {
      const label = ev.note || ev.type;
      const estW = Math.max(76, Math.min(240, label.length * 13 + 34));
      const x = ev.t * zoom;
      let row = 0;
      if (x < rowLastRight[0] + 10 && x >= rowLastRight[1] + 10) {
        row = 1;
      } else if (x < rowLastRight[0] + 10 && x < rowLastRight[1] + 10) {
        row = rowLastRight[0] <= rowLastRight[1] ? 0 : 1;
      }
      rowLastRight[row] = x + estW;
      return { ev, row, x };
    });
  }, [project.events, zoom]);

  // Non-passive Ctrl+Wheel zoom
  useEffect(() => {
    const el = laneScrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      setZoom((prev) => clamp(Math.round(prev * factor), 40, 600));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Scoped keyboard shortcuts (Del / Ctrl+C / Ctrl+V / Ctrl+A / Ctrl+Z)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (key === 'delete' || key === 'backspace') {
        if (selectedCells.length > 0 || selectedClipIds.length > 0 || selectedClipId || selectedEventId) {
          e.preventDefault();
          onDeleteSelection();
        }
        return;
      }
      if (mod && key === 'c') {
        if (selectedCells.length > 0 || selectedClipIds.length > 0 || selectedClipId) {
          e.preventDefault();
          onCopySelection();
        }
        return;
      }
      if (mod && key === 'v') {
        e.preventDefault();
        onPasteSelection();
        return;
      }
      if (mod && key === 'a') {
        if (rootRef.current && (rootRef.current.contains(active) || active === document.body)) {
          e.preventDefault();
          onSelectAllClips();
        }
        return;
      }
      if (mod && key === 'z' && !e.shiftKey) {
        if (canUndo && rootRef.current && rootRef.current.contains(active)) {
          e.preventDefault();
          onUndo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canUndo,
    onCopySelection,
    onDeleteSelection,
    onPasteSelection,
    onSelectAllClips,
    onUndo,
    selectedCells.length,
    selectedClipId,
    selectedClipIds.length,
    selectedEventId,
  ]);

  const objectRowRects = useMemo(() => {
    const startY = RULER_H + EVENT_LANE_H;
    return project.objects.map((obj, idx) => ({
      objId: obj.id,
      top: startY + idx * OBJ_ROW_H,
      bottom: startY + (idx + 1) * OBJ_ROW_H,
    }));
  }, [project.objects]);

  useEffect(() => {
    if (!dragOp) return;

    const onMove = (e: PointerEvent) => {
      if (dragOp.kind === 'scrub') {
        const scroller = laneScrollRef.current;
        if (!scroller) return;
        const rect = scroller.getBoundingClientRect();
        const x = e.clientX - rect.left + scroller.scrollLeft;
        onSeek(clamp(snapIfNeeded(x / zoom), 0, duration));
        return;
      }

      const dt = (e.clientX - dragOp.startX) / zoom;
      if (dragOp.kind === 'clip_move') {
        const len = Math.max(0.02, dragOp.origT1 - dragOp.origT0);
        const nextT0 = clamp(snapIfNeeded(dragOp.origT0 + dt), 0, Math.max(0, duration - len));
        onMoveClip(dragOp.id, nextT0, round4(nextT0 + len), false);
      } else if (dragOp.kind === 'fx_move') {
        const len = Math.max(0.05, dragOp.origT1 - dragOp.origT0);
        const nextT0 = clamp(snapIfNeeded(dragOp.origT0 + dt), 0, Math.max(0, duration - len));
        onMoveFxTiming(dragOp.id, nextT0, round4(nextT0 + len), false);
      } else if (dragOp.kind === 'fx_left') {
        const nextT0 = clamp(snapIfNeeded(dragOp.origT0 + dt), 0, dragOp.origT1 - 0.05);
        onMoveFxTiming(dragOp.id, nextT0, dragOp.origT1, false);
      } else if (dragOp.kind === 'fx_right') {
        const nextT1 = clamp(snapIfNeeded(dragOp.origT1 + dt), dragOp.origT0 + 0.05, duration + 2);
        onMoveFxTiming(dragOp.id, dragOp.origT0, nextT1, false);
      } else if (dragOp.kind === 'kf_move') {
        const nextT = clamp(snapIfNeeded(dragOp.origT + dt), 0, duration);
        onMovePosKeyframe(dragOp.objId, dragOp.keyIndex, nextT, false);
      }
    };

    const onUp = (e: PointerEvent) => {
      if (dragOp.kind !== 'scrub') {
        const dt = (e.clientX - dragOp.startX) / zoom;
        if (Math.abs(dt) > 1e-4) {
          if (dragOp.kind === 'clip_move') {
            const len = Math.max(0.02, dragOp.origT1 - dragOp.origT0);
            const nextT0 = clamp(snapIfNeeded(dragOp.origT0 + dt), 0, Math.max(0, duration - len));
            onMoveClip(dragOp.id, nextT0, round4(nextT0 + len), true);
          } else if (dragOp.kind === 'fx_move') {
            const len = Math.max(0.05, dragOp.origT1 - dragOp.origT0);
            const nextT0 = clamp(snapIfNeeded(dragOp.origT0 + dt), 0, Math.max(0, duration - len));
            onMoveFxTiming(dragOp.id, nextT0, round4(nextT0 + len), true);
          } else if (dragOp.kind === 'fx_left') {
            const nextT0 = clamp(snapIfNeeded(dragOp.origT0 + dt), 0, dragOp.origT1 - 0.05);
            onMoveFxTiming(dragOp.id, nextT0, dragOp.origT1, true);
          } else if (dragOp.kind === 'fx_right') {
            const nextT1 = clamp(snapIfNeeded(dragOp.origT1 + dt), dragOp.origT0 + 0.05, duration + 2);
            onMoveFxTiming(dragOp.id, dragOp.origT0, nextT1, true);
          } else if (dragOp.kind === 'kf_move') {
            const nextT = clamp(snapIfNeeded(dragOp.origT + dt), 0, duration);
            onMovePosKeyframe(dragOp.objId, dragOp.keyIndex, nextT, true);
          }
        }
      }
      setDragOp(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragOp, duration, onMoveClip, onMoveFxTiming, onMovePosKeyframe, onSeek, snapIfNeeded, zoom]);

  // Ctrl + Drag marquee box selection for frame cells
  useEffect(() => {
    if (!marquee) return;

    const onMove = (e: PointerEvent) => {
      const content = laneContentRef.current;
      if (!content) return;
      const rect = content.getBoundingClientRect();
      setMarquee((prev) =>
        prev ? { ...prev, curX: e.clientX - rect.left, curY: e.clientY - rect.top } : null
      );
    };

    const onUp = (e: PointerEvent) => {
      const content = laneContentRef.current;
      if (content) {
        const rect = content.getBoundingClientRect();
        const endX = e.clientX - rect.left;
        const endY = e.clientY - rect.top;
        const minX = Math.min(marquee.startX, endX);
        const maxX = Math.max(marquee.startX, endX);
        const minY = Math.min(marquee.startY, endY);
        const maxY = Math.max(marquee.startY, endY);

        if (maxX - minX > 4 || maxY - minY > 4) {
          const hitCells: SelectedCellRef[] = [];
          const hitClipSet = new Set<string>();

          for (const row of objectRowRects) {
            const barTop = row.top + 4;
            const barBottom = row.top + 34;
            if (maxY < barTop || minY > barBottom) continue;

            const rowClips = project.clips.filter((c) => c.object === row.objId);
            for (const clip of rowClips) {
              const cells = getClipCells(project, clip);
              let cursorT = clip.t0;
              for (let idx = 0; idx < cells.length; idx++) {
                const cell = cells[idx];
                const cellLeft = cursorT * zoom;
                const cellRight = (cursorT + cell.duration_s) * zoom;
                cursorT += cell.duration_s;
                if (cellRight >= minX && cellLeft <= maxX) {
                  hitCells.push({ clipId: clip.id, cellIndex: idx });
                  hitClipSet.add(clip.id);
                }
              }
            }
          }

          if (hitCells.length > 0) {
            onSetSelectedCells(hitCells);
            onSetSelectedClipIds(Array.from(hitClipSet));
            onSelectClip(hitCells[0].clipId);
          }
        }
      }
      setMarquee(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [marquee, objectRowRects, onSelectClip, onSetSelectedCells, onSetSelectedClipIds, project, zoom]);

  const handleLanePointerDown = (e: React.PointerEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.button === 0) {
      const content = laneContentRef.current;
      if (!content) return;
      const rect = content.getBoundingClientRect();
      e.preventDefault();
      rootRef.current?.focus();
      setMarquee({
        startX: e.clientX - rect.left,
        startY: e.clientY - rect.top,
        curX: e.clientX - rect.left,
        curY: e.clientY - rect.top,
      });
    }
  };

  // Shift+Click same-track range selection helper
  const handleCellClick = (
    e: React.MouseEvent,
    clip: TimelineClip,
    objId: string,
    cellIdx: number,
    startS: number
  ) => {
    e.stopPropagation();
    rootRef.current?.focus();
    const obj = project.objects.find((o) => o.id === objId);
    if (obj?.locked) return;

    const ref: SelectedCellRef = { clipId: clip.id, cellIndex: cellIdx };

    if (e.shiftKey && anchorCell) {
      const anchorClip = project.clips.find((c) => c.id === anchorCell.clipId);
      // MUST be the same object track! Otherwise ignore Shift selection.
      if (!anchorClip || anchorClip.object !== objId) {
        return;
      }
      const sameTrackClips = project.clips
        .filter((c) => c.object === objId)
        .sort((a, b) => a.t0 - b.t0);
      const flat: SelectedCellRef[] = [];
      for (const tc of sameTrackClips) {
        const tcCells = getClipCells(project, tc);
        for (let i = 0; i < tcCells.length; i++) {
          flat.push({ clipId: tc.id, cellIndex: i });
        }
      }
      const iA = flat.findIndex(
        (x) => x.clipId === anchorCell.clipId && x.cellIndex === anchorCell.cellIndex
      );
      const iB = flat.findIndex((x) => x.clipId === ref.clipId && x.cellIndex === ref.cellIndex);
      if (iA >= 0 && iB >= 0) {
        const [lo, hi] = iA <= iB ? [iA, iB] : [iB, iA];
        const range = flat.slice(lo, hi + 1);
        onSetSelectedCells(range);
        onSetSelectedClipIds(Array.from(new Set(range.map((r) => r.clipId))));
        onSelectClip(clip.id, objId);
        return;
      }
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      const key = `${clip.id}::${cellIdx}`;
      const exists = selectedCellKeySet.has(key);
      const next = exists
        ? selectedCells.filter((c) => !(c.clipId === clip.id && c.cellIndex === cellIdx))
        : [...selectedCells, ref];
      onSetSelectedCells(next);
      onSelectClip(clip.id, objId);
      setAnchorCell(ref);
      if (!selectedClipSet.has(clip.id)) {
        onSetSelectedClipIds([...selectedClipIds, clip.id]);
      }
      return;
    }

    // Normal click: select single yellow cell, clear multi-clip border
    setAnchorCell(ref);
    onSetSelectedCells([ref]);
    onSetSelectedClipIds([]);
    onSelectClip(clip.id, objId);
    onSeek(snapIfNeeded(startS));
  };

  const handleLaneDragOver = (e: React.DragEvent, objectIdHint: string | null) => {
    if (!Array.from(e.dataTransfer.types).includes('application/x-ffrs-action')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const scroller = laneScrollRef.current;
    if (scroller) {
      const rect = scroller.getBoundingClientRect();
      const x = e.clientX - rect.left + scroller.scrollLeft;
      setDropHoverTime(clamp(snapIfNeeded(x / zoom), 0, duration));
    }
    setDropHoverObjId(objectIdHint);
  };

  const handleLaneDrop = (e: React.DragEvent, objectIdHint: string | null) => {
    const raw = e.dataTransfer.getData('application/x-ffrs-action');
    if (!raw) return;
    e.preventDefault();
    e.stopPropagation();
    const scroller = laneScrollRef.current;
    let dropTimeS = currentTime;
    if (scroller) {
      const rect = scroller.getBoundingClientRect();
      const x = e.clientX - rect.left + scroller.scrollLeft;
      dropTimeS = clamp(snapIfNeeded(x / zoom), 0, duration);
    }
    setDropHoverObjId(undefined);
    setDropHoverTime(null);
    try {
      const payload = JSON.parse(raw) as ActionDropPayload;
      onDropActionToTimeline(payload, objectIdHint, dropTimeS);
    } catch {
      // ignore
    }
  };

  const ticks = useMemo(() => {
    const step = zoom >= 260 ? 0.25 : zoom >= 120 ? 0.5 : 1;
    const majorEvery = step === 0.25 ? 4 : step === 0.5 ? 2 : 1;
    const list: Array<{ t: number; major: boolean }> = [];
    const maxT = Math.ceil(duration + 1);
    let idx = 0;
    for (let t = 0; t <= maxT + 1e-6; t += step) {
      list.push({ t: round4(t), major: idx % majorEvery === 0 });
      idx++;
    }
    return list;
  }, [duration, zoom]);

  const selectedCellKeySet = useMemo(
    () => new Set(selectedCells.map((c) => `${c.clipId}::${c.cellIndex}`)),
    [selectedCells]
  );

  const selectedClipSet = useMemo(() => {
    const s = new Set(selectedClipIds);
    if (selectedClipId && selectedCells.length === 0) s.add(selectedClipId);
    return s;
  }, [selectedCells.length, selectedClipId, selectedClipIds]);

  const bodyHeight = Math.max(80, height - 40);

  return (
    <section
      ref={rootRef}
      tabIndex={0}
      style={{ height }}
      className="bg-[#111318] flex flex-col shrink-0 select-none outline-none focus:ring-1 focus:ring-inset focus:ring-sky-500/20"
    >
      {/* PR 3-Column Transport Bar (Play button dead center) */}
      <div className="h-[40px] px-3 border-b border-white/[0.08] bg-[#161920] grid grid-cols-3 items-center gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
          <div className="font-mono-num text-[12px] text-amber-300 bg-[#0d0f13] px-2 py-0.5 rounded border border-white/[0.08] shrink-0">
            {formatTimecode(currentTime)}
            <span className="text-slate-500 text-[10px] ml-1.5">
              F{String(frame.outputFrame).padStart(3, '0')}
            </span>
          </div>
          {loopRange ? (
            <div className="text-[10px] text-amber-300 bg-amber-500/15 border border-amber-400/40 px-1.5 py-0.5 rounded font-mono-num shrink-0 hidden md:block">
              循环 {loopRange.t0.toFixed(2)}–{loopRange.t1.toFixed(2)}s
            </div>
          ) : activeObj && activeObj.actionName ? (
            <div className="text-[10px] text-slate-400 font-mono-num truncate hidden md:block">
              格{activeObj.sourceCellIndex + 1} · #{activeObj.sourceFrame} ·{' '}
              {activeObj.cellDurationS.toFixed(4)}s
            </div>
          ) : null}
          {clipboardHint && (
            <div className="text-[10px] text-sky-300 truncate hidden lg:block">
              剪贴板: {clipboardHint}
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-1">
          <button
            onClick={() => onSeek(loopRange ? loopRange.t0 : 0)}
            title="跳到开头"
            className="w-7 h-7 rounded flex items-center justify-center text-slate-300 hover:bg-white/[0.08]"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onStepFrame(-1)}
            title="上一帧 (←)"
            className="w-7 h-7 rounded flex items-center justify-center text-slate-300 hover:bg-white/[0.08]"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={onTogglePlay}
            title={loopRange ? '循环播放选中连续格子 (Space)' : '播放 / 暂停 (Space)'}
            className="px-3.5 h-7 rounded bg-sky-500 hover:bg-sky-400 text-[#09111a] font-medium text-[11px] flex items-center gap-1.5 shadow-sm"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? '暂停' : '播放'}
          </button>
          <button
            onClick={() => onStepFrame(1)}
            title="下一帧 (→)"
            className="w-7 h-7 rounded flex items-center justify-center text-slate-300 hover:bg-white/[0.08]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => onSeek(loopRange ? loopRange.t1 : duration)}
            title="跳到末尾"
            className="w-7 h-7 rounded flex items-center justify-center text-slate-300 hover:bg-white/[0.08]"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-1.5 overflow-hidden">
          <div className="hidden xl:flex items-center gap-0.5 mr-1">
            <button
              onClick={onCopySelection}
              disabled={selectedCells.length === 0 && selectedClipIds.length === 0 && !selectedClipId}
              title="复制选中格/片段 (Ctrl+C)"
              className="w-6 h-6 rounded flex items-center justify-center text-slate-300 hover:bg-white/[0.08] disabled:opacity-30"
            >
              <Copy className="w-3 h-3" />
            </button>
            <button
              onClick={onDeleteSelection}
              disabled={
                selectedCells.length === 0 &&
                selectedClipIds.length === 0 &&
                !selectedClipId &&
                !selectedEventId
              }
              title="删除选中 (Del)"
              className="w-6 h-6 rounded flex items-center justify-center text-rose-300 hover:bg-rose-500/20 disabled:opacity-30"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>

          <label
            title="仅改变预览采样帧率，绝不修改已有格子的真实秒数 (duration_s)"
            className="flex items-center gap-1 text-[10px] text-slate-400 shrink-0"
          >
            <span>FPS</span>
            <select
              value={fps}
              onChange={(e) => onChangePreviewFps(Number(e.target.value))}
              className="px-1 py-0.5 rounded bg-[#0d0f13] border border-white/[0.1] text-[10px] text-amber-300 font-mono-num"
            >
              {[6, 12, 24, 30, 60].map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>

          <button
            onClick={onAddEventAtCurrent}
            className="px-1.5 py-0.5 rounded bg-[#232834] hover:bg-[#2c3342] text-slate-200 text-[10px] flex items-center gap-1 shrink-0"
            title="在当前时间添加事件标记"
          >
            <Flag className="w-3 h-3 text-amber-400" />
            事件
          </button>

          <button
            onClick={onToggleSnap}
            className={`px-1.5 py-0.5 rounded text-[10px] border shrink-0 ${
              snapEnabled
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                : 'bg-[#1a1e26] border-white/[0.08] text-slate-400'
            }`}
          >
            吸附
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              onClick={() => setZoom((z) => clamp(Math.round(z / 1.25), 40, 600))}
              title="缩小时间轴 (Ctrl+滚轮↓)"
              className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:bg-white/[0.08]"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <span className="text-[10px] font-mono-num text-slate-400 w-9 text-center hidden sm:inline">
              {zoom}
            </span>
            <button
              onClick={() => setZoom((z) => clamp(Math.round(z * 1.25), 40, 600))}
              title="放大时间轴 (Ctrl+滚轮↑)"
              className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:bg-white/[0.08]"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Tracks Area */}
      <div className="flex flex-1 min-h-0 overflow-hidden" style={{ maxHeight: bodyHeight }}>
        {/* Widened Fixed Left Track Labels with Eye + Lock + Delete */}
        <div
          className="border-r border-white/[0.08] bg-[#14171d] shrink-0 overflow-y-auto overflow-x-hidden"
          style={{ width: LABEL_COL_W }}
        >
          <div
            className="px-2.5 flex items-center justify-between text-[10px] text-slate-500 border-b border-white/[0.06]"
            style={{ height: RULER_H }}
          >
            <span>轨道（Shift连选/Ctrl框选）</span>
          </div>
          <div
            className="px-2.5 flex items-center justify-between text-[10px] text-amber-300/80 border-b border-white/[0.06]"
            style={{ height: EVENT_LANE_H }}
          >
            <span>事件标记</span>
            <span className="text-[9px] text-slate-500">双行</span>
          </div>

          {project.objects.map((obj) => {
            const isSel = obj.id === selectedObjectId;
            return (
              <div
                key={obj.id}
                onClick={() => onSelectObject(obj.id)}
                style={{ height: OBJ_ROW_H }}
                className={`px-2 flex items-center justify-between gap-1 border-b border-white/[0.06] cursor-pointer ${
                  isSel ? 'bg-sky-500/12 text-sky-200' : 'hover:bg-white/[0.03] text-slate-200'
                }`}
              >
                <div className="flex items-center gap-1 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleObjectVisible(obj.id);
                    }}
                    title={obj.visible ? '隐藏该对象轨道' : '显示该对象轨道'}
                    className={`p-1 rounded hover:bg-white/10 shrink-0 ${
                      obj.visible ? 'text-slate-300' : 'text-slate-600'
                    }`}
                  >
                    {obj.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleObjectLock(obj.id);
                    }}
                    title={obj.locked ? '解锁该轨道' : '锁定该轨道（类似 PR，锁后不可拖改删除）'}
                    className={`p-1 rounded hover:bg-white/10 shrink-0 ${
                      obj.locked ? 'text-amber-400' : 'text-slate-500'
                    }`}
                  >
                    {obj.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  </button>
                  <span className="text-[11px] font-medium truncate">{obj.name}</span>
                </div>
                <button
                  type="button"
                  disabled={Boolean(obj.locked)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!obj.locked) onDeleteObject(obj.id);
                  }}
                  title={obj.locked ? '轨道已锁定，请先解锁' : '删除该对象及轨道（删后资产可重新生成）'}
                  className="p-1 rounded hover:bg-rose-500/20 text-slate-500 hover:text-rose-300 disabled:opacity-30 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}

          {project.fx.map((fx) => {
            const isSel = fx.id === selectedFxId;
            return (
              <div
                key={fx.id}
                onClick={() => onSelectFx(fx.id)}
                style={{ height: FX_ROW_H }}
                className={`px-2.5 flex items-center border-b border-white/[0.05] cursor-pointer ${
                  isSel ? 'bg-fuchsia-500/12 text-fuchsia-200' : 'hover:bg-white/[0.03] text-slate-300'
                }`}
              >
                <div className="text-[11px] truncate">{fx.name}</div>
              </div>
            );
          })}

          {project.objects.length === 0 && project.fx.length === 0 && (
            <div className="px-2.5 py-6 text-[10px] text-slate-600 leading-relaxed">
              暂无轨道对象。请先导入素材并点击「+ 对象」。
            </div>
          )}
        </div>

        {/* Scrollable Right Lane Canvas */}
        <div
          ref={laneScrollRef}
          className="flex-1 overflow-auto relative bg-[#0f1116]"
          onDragOver={(e) => handleLaneDragOver(e, null)}
          onDragLeave={() => {
            setDropHoverObjId(undefined);
            setDropHoverTime(null);
          }}
          onDrop={(e) => handleLaneDrop(e, null)}
        >
          <div
            ref={laneContentRef}
            className="relative min-h-full"
            style={{ width: totalWidth }}
            onPointerDown={handleLanePointerDown}
          >
            {/* Time Ruler */}
            <div
              className="border-b border-white/[0.08] bg-[#161920] relative cursor-ew-resize sticky top-0 z-20"
              style={{ height: RULER_H }}
              onPointerDown={(e) => {
                if (e.ctrlKey || e.metaKey) return;
                e.preventDefault();
                rootRef.current?.focus();
                const scroller = laneScrollRef.current;
                if (scroller) {
                  const rect = scroller.getBoundingClientRect();
                  const x = e.clientX - rect.left + scroller.scrollLeft;
                  onSeek(clamp(snapIfNeeded(x / zoom), 0, duration));
                }
                setDragOp({ kind: 'scrub' });
              }}
            >
              {ticks.map((tick) => (
                <div
                  key={tick.t}
                  className="absolute bottom-0 pointer-events-none"
                  style={{ left: tick.t * zoom }}
                >
                  <div
                    className={
                      tick.major ? 'h-3 border-l border-slate-400/70' : 'h-1.5 border-l border-slate-600/70'
                    }
                  />
                  {tick.major && (
                    <span className="absolute -top-3.5 left-1 text-[9px] font-mono-num text-slate-400 whitespace-nowrap">
                      {tick.t.toFixed(tick.t % 1 === 0 ? 0 : 1)}s
                    </span>
                  )}
                </div>
              ))}
            </div>

            {/* Loop Range Banner Highlight */}
            {loopRange && (
              <div
                className="absolute top-[28px] bottom-0 bg-amber-400/[0.04] border-x border-amber-400/40 pointer-events-none z-0"
                style={{
                  left: loopRange.t0 * zoom,
                  width: Math.max(4, (loopRange.t1 - loopRange.t0) * zoom),
                }}
              />
            )}

            {/* Two-row Event Marker Lane */}
            <div
              className="border-b border-white/[0.06] relative bg-[#12151b]"
              style={{ height: EVENT_LANE_H }}
            >
              <div
                className="absolute left-0 right-0 border-t border-white/[0.04] pointer-events-none"
                style={{ top: EVENT_LANE_H / 2 }}
              />
              {placedEvents.map(({ ev, row, x }) => {
                const color = EVENT_COLORS[ev.type] ?? '#94a3b8';
                const isSel = ev.id === selectedEventId;
                return (
                  <button
                    key={ev.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectEvent(ev.id);
                      onSeek(ev.t);
                    }}
                    style={{
                      left: x,
                      top: row === 0 ? 4 : EVENT_LANE_H / 2 + 4,
                    }}
                    title={`${ev.type} @ ${ev.t.toFixed(3)}s ${ev.note ?? ''}`}
                    className={`absolute h-[20px] px-1.5 rounded text-[10px] flex items-center gap-1 whitespace-nowrap transition-transform ${
                      isSel
                        ? 'ring-2 ring-white bg-[#283040] text-white z-10'
                        : 'bg-[#1c212c] text-slate-200 hover:bg-[#252c3b]'
                    }`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ background: color }}
                    />
                    <span>{ev.note || ev.type}</span>
                  </button>
                );
              })}
            </div>

            {/* Object Tracks */}
            {project.objects.map((obj) => {
              const objClips = project.clips.filter((c) => c.object === obj.id);
              const posKeys = project.tracks[obj.id]?.pos ?? [];
              const isDropTarget = dropHoverObjId === obj.id;
              return (
                <div
                  key={obj.id}
                  style={{ height: OBJ_ROW_H }}
                  onDragOver={(e) => {
                    e.stopPropagation();
                    handleLaneDragOver(e, obj.id);
                  }}
                  onDrop={(e) => handleLaneDrop(e, obj.id)}
                  className={`border-b border-white/[0.06] relative transition-colors ${
                    obj.locked ? 'opacity-70' : ''
                  } ${
                    isDropTarget
                      ? 'bg-sky-500/12 ring-1 ring-inset ring-sky-400/60'
                      : obj.id === selectedObjectId
                        ? 'bg-sky-500/[0.04]'
                        : ''
                  }`}
                >
                  {ticks
                    .filter((t) => t.major)
                    .map((tick) => (
                      <div
                        key={tick.t}
                        className="absolute top-0 bottom-0 border-l border-white/[0.03] pointer-events-none"
                        style={{ left: tick.t * zoom }}
                      />
                    ))}

                  {objClips.map((clip) => {
                    const cells = getClipCells(project, clip);
                    const clipTotalS = cells.reduce((acc, c) => acc + c.duration_s, 0);
                    const clipLeft = clip.t0 * zoom;
                    const clipW = Math.max(12, clipTotalS * zoom);
                    const isWholeClipYellow = selectedClipSet.has(clip.id);

                    let cursorOffsetS = 0;
                    return (
                      <div
                        key={clip.id}
                        style={{ left: clipLeft, width: clipW }}
                        onClick={(e) => {
                          // Clicking the clip bar edge / header clears cell selection & highlights whole clip border yellow!
                          e.stopPropagation();
                          rootRef.current?.focus();
                          if (obj.locked) return;
                          onSetSelectedCells([]);
                          onSetSelectedClipIds([clip.id]);
                          onSelectClip(clip.id, obj.id);
                          setAnchorCell(null);
                        }}
                        onPointerDown={(e) => {
                          if (e.ctrlKey || e.metaKey || e.shiftKey || obj.locked) return;
                          // Only drag clip from its outer border/padding (not dragging off individual cells unexpectedly)
                          e.stopPropagation();
                          rootRef.current?.focus();
                          onSelectClip(clip.id, obj.id);
                          setDragOp({
                            kind: 'clip_move',
                            id: clip.id,
                            origT0: clip.t0,
                            origT1: clip.t0 + clipTotalS,
                            startX: e.clientX,
                          });
                        }}
                        title={`${clip.action} · 边缘拖动移动整条片段 · 点击边线全框变黄（按 Del 删除）`}
                        className={`absolute top-1 h-[30px] p-[2px] rounded-[3px] flex overflow-hidden cursor-move border-2 transition-colors ${
                          isWholeClipYellow
                            ? 'border-amber-400 shadow-[0_0_0_1px_rgba(251,191,36,0.45)] z-10'
                            : 'border-sky-500/45 hover:border-sky-400/80'
                        }`}
                      >
                        {cells.map((cell, cellIdx) => {
                          const cellW = Math.max(2, cell.duration_s * zoom);
                          const isCellSel = selectedCellKeySet.has(`${clip.id}::${cellIdx}`);
                          const startS = clip.t0 + cursorOffsetS;
                          cursorOffsetS += cell.duration_s;
                          const isEven = cellIdx % 2 === 0;
                          return (
                            <div
                              key={cell.id || `${clip.id}_${cellIdx}`}
                              style={{ width: cellW }}
                              title={`${clip.action} · 格${cellIdx + 1} · 源帧#${cell.frame} · 时长 ${cell.duration_s.toFixed(4)}s（Shift+点连选 / Ctrl+拖框选）`}
                              onClick={(e) => handleCellClick(e, clip, obj.id, cellIdx, startS)}
                              className={`h-full shrink-0 border-r border-[#0d121a]/70 flex items-center justify-center overflow-hidden text-[9px] font-mono-num cursor-default transition-colors ${
                                isCellSel
                                  ? 'bg-amber-400 text-[#12161f] font-bold ring-1 ring-inset ring-amber-200'
                                  : isEven
                                    ? 'bg-[#214b70]/90 text-sky-100 hover:bg-[#2a5c88]'
                                    : 'bg-[#1a3e5e]/90 text-sky-200/90 hover:bg-[#24527a]'
                              }`}
                            >
                              {cellW >= 16 ? (
                                <span className="truncate px-0.5 leading-none">{cell.frame}</span>
                              ) : null}
                            </div>
                          );
                        })}

                        <span className="pointer-events-none absolute top-[1px] left-1 text-[8px] leading-tight text-white/70 drop-shadow truncate max-w-[90%]">
                          {clip.action}
                        </span>
                      </div>
                    );
                  })}

                  {/* Position Keyframe Diamonds */}
                  {posKeys.map((kf, idx) => (
                    <div
                      key={kf.id ?? idx}
                      title={`位置关键帧 @ ${kf.t.toFixed(3)}s (${Math.round(kf.x)}, ${Math.round(kf.y)}) [${kf.easing ?? 'linear'}]`}
                      style={{ left: kf.t * zoom - 4 }}
                      onPointerDown={(e) => {
                        if (obj.locked) return;
                        e.stopPropagation();
                        e.preventDefault();
                        onSelectObject(obj.id);
                        onSeek(kf.t);
                        setDragOp({
                          kind: 'kf_move',
                          objId: obj.id,
                          keyIndex: idx,
                          origT: kf.t,
                          startX: e.clientX,
                        });
                      }}
                      className="absolute bottom-[3px] w-[9px] h-[9px] rotate-45 bg-amber-400 border border-[#0f1116] hover:scale-125 transition-transform cursor-ew-resize z-10"
                    />
                  ))}
                </div>
              );
            })}

            {/* FX Tracks */}
            {project.fx.map((fx) => {
              const left = fx.t0 * zoom;
              const widthPx = Math.max(18, (fx.t1 - fx.t0) * zoom);
              const isSel = fx.id === selectedFxId;
              return (
                <div
                  key={fx.id}
                  style={{ height: FX_ROW_H }}
                  className={`border-b border-white/[0.05] relative ${
                    isSel ? 'bg-fuchsia-500/[0.05]' : ''
                  }`}
                >
                  <div
                    style={{ left, width: widthPx }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      onSelectFx(fx.id);
                      setDragOp({
                        kind: 'fx_move',
                        id: fx.id,
                        origT0: fx.t0,
                        origT1: fx.t1,
                        startX: e.clientX,
                      });
                    }}
                    className={`absolute top-1.5 h-[22px] rounded px-2 flex items-center cursor-move text-[10px] truncate border ${
                      isSel
                        ? 'bg-fuchsia-500/35 border-amber-400 text-white'
                        : fx.kind === 'projectile'
                          ? 'bg-purple-500/25 border-purple-400/50 text-purple-100'
                          : 'bg-amber-500/22 border-amber-400/45 text-amber-100'
                    }`}
                  >
                    <span
                      className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectFx(fx.id);
                        setDragOp({
                          kind: 'fx_left',
                          id: fx.id,
                          origT0: fx.t0,
                          origT1: fx.t1,
                          startX: e.clientX,
                        });
                      }}
                    />
                    <span className="truncate">{fx.name}</span>
                    <span
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectFx(fx.id);
                        setDragOp({
                          kind: 'fx_right',
                          id: fx.id,
                          origT0: fx.t0,
                          origT1: fx.t1,
                          startX: e.clientX,
                        });
                      }}
                    />
                  </div>
                </div>
              );
            })}

            {dropHoverTime !== null && (
              <div
                className="absolute top-0 bottom-0 w-[2px] bg-sky-400/80 pointer-events-none z-25"
                style={{ left: dropHoverTime * zoom }}
              />
            )}

            {marquee && (
              <div
                className="absolute border border-sky-400 bg-sky-400/18 pointer-events-none z-30"
                style={{
                  left: Math.min(marquee.startX, marquee.curX),
                  top: Math.min(marquee.startY, marquee.curY),
                  width: Math.abs(marquee.curX - marquee.startX),
                  height: Math.abs(marquee.curY - marquee.startY),
                }}
              />
            )}

            {/* Playhead */}
            <div
              className="absolute top-0 bottom-0 w-[2px] bg-amber-400 pointer-events-none z-30"
              style={{ left: currentTime * zoom }}
            >
              <div className="w-2.5 h-2.5 -ml-[4px] bg-amber-400 rotate-45 -mt-1" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
