import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Film, Monitor } from 'lucide-react';
import type { EvaluatedStageFrame, ObjectKind, Point2D, WorkshopProject } from '../types/project';
import { type ImageCache, getObjectSelectionBox, renderStageToCanvas } from '../core/stageRenderer';

interface StageCanvasProps {
  project: WorkshopProject;
  frame: EvaluatedStageFrame;
  imageCache: ImageCache;
  selectedObjectId: string | null;
  selectedFxId: string | null;
  activeView: 'stage' | 'anim';
  onChangeView: (view: 'stage' | 'anim') => void;
  onSelectObject: (id: string | null) => void;
  onSelectFx: (id: string | null) => void;
  onMoveObject: (objectId: string, pos: Point2D, commit: boolean) => void;
  onScaleObject: (objectId: string, scale: number, commit: boolean) => void;
  onRotateObject: (objectId: string, rotationDeg: number, commit: boolean) => void;
  onDeleteSelectedObject: () => void;
  onMoveFx: (fxId: string, pos: Point2D, commit: boolean) => void;
  onMoveTrajectoryPoint: (
    fxId: string,
    key: 'a' | 'h' | 'c',
    pos: [number, number],
    commit: boolean
  ) => void;
  onToggleLinesHiddenOnly: () => void;
  onDropAssetToStage: (assetId: string, kind: ObjectKind, pos: Point2D) => void;
  onRejectActionDrop?: () => void;
}

type DragTarget =
  | { type: 'obj'; id: string; offsetX: number; offsetY: number }
  | { type: 'obj_scale'; id: string; cx: number; cy: number; startDist: number; origScale: number }
  | { type: 'obj_rotate'; id: string; cx: number; cy: number }
  | { type: 'fx_world'; id: string; offsetX: number; offsetY: number }
  | { type: 'traj'; fxId: string; pointKey: 'a' | 'h' | 'c' };

export const StageCanvas: React.FC<StageCanvasProps> = ({
  project,
  frame,
  imageCache,
  selectedObjectId,
  selectedFxId,
  activeView,
  onChangeView,
  onSelectObject,
  onSelectFx,
  onMoveObject,
  onScaleObject,
  onRotateObject,
  onDeleteSelectedObject,
  onMoveFx,
  onMoveTrajectoryPoint,
  onToggleLinesHiddenOnly,
  onDropAssetToStage,
  onRejectActionDrop,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string>('cursor-default');
  const [cursorStagePos, setCursorStagePos] = useState<Point2D | null>(null);
  const [dropState, setDropState] = useState<'none' | 'accept' | 'reject'>('none');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderStageToCanvas(ctx, project, frame, imageCache, {
      selectedObjectId,
      selectedFxId,
      interactiveHandles: true,
      showPlaceholderBadge: true,
    });
  }, [project, frame, imageCache, selectedObjectId, selectedFxId]);

  // Allow deleting the selected stage object with Del / Backspace
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) {
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObjectId && activeView === 'stage') {
        // Only act directly if focus is on canvas or body so TimelinePanel cell delete wins when timeline is focused
        if (active === canvasRef.current) {
          e.preventDefault();
          onDeleteSelectedObject();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, onDeleteSelectedObject, selectedObjectId]);

  const clientToStage = (clientX: number, clientY: number): Point2D => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = project.stage.width / Math.max(1, rect.width);
    const scaleY = project.stage.height / Math.max(1, rect.height);
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };

  const detectHandleHover = (pt: Point2D): { kind: 'rotate' | 'scale' | 'obj' | 'none'; objId?: string } => {
    if (selectedObjectId) {
      const selObj = frame.objects.find((o) => o.id === selectedObjectId && o.visible);
      const sceneObj = project.objects.find((o) => o.id === selectedObjectId);
      if (selObj && !sceneObj?.locked) {
        const box = getObjectSelectionBox(selObj);
        if (Math.hypot(pt.x - box.handles.rotate.x, pt.y - box.handles.rotate.y) < 14) {
          return { kind: 'rotate', objId: selObj.id };
        }
        for (const key of ['top', 'bottom', 'left', 'right'] as const) {
          const hp = box.handles[key];
          if (Math.hypot(pt.x - hp.x, pt.y - hp.y) < 13) {
            return { kind: 'scale', objId: selObj.id };
          }
        }
        // Check dashed box edge zone for rotate cursor
        const dx = pt.x - box.cx;
        const dy = pt.y - box.cy;
        const lx = dx * Math.cos(-box.rotationRad) - dy * Math.sin(-box.rotationRad);
        const ly = dx * Math.sin(-box.rotationRad) + dy * Math.cos(-box.rotationRad);
        const nearHoriz = Math.abs(Math.abs(ly) - box.halfH) < 9 && Math.abs(lx) <= box.halfW + 10;
        const nearVert = Math.abs(Math.abs(lx) - box.halfW) < 9 && Math.abs(ly) <= box.halfH + 10;
        if (nearHoriz || nearVert) {
          return { kind: 'rotate', objId: selObj.id };
        }
      }
    }
    return { kind: 'none' };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = clientToStage(e.clientX, e.clientY);
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);

    // 0. Selected object transform handles (rotate 360° & 4-midpoint aspect-locked scale)
    if (selectedObjectId) {
      const selObj = frame.objects.find((o) => o.id === selectedObjectId && o.visible);
      const sceneObj = project.objects.find((o) => o.id === selectedObjectId);
      if (selObj && !sceneObj?.locked) {
        const hover = detectHandleHover(pt);
        const box = getObjectSelectionBox(selObj);
        if (hover.kind === 'rotate') {
          setDragTarget({ type: 'obj_rotate', id: selObj.id, cx: box.cx, cy: box.cy });
          return;
        }
        if (hover.kind === 'scale') {
          const startDist = Math.max(12, Math.hypot(pt.x - box.cx, pt.y - box.cy));
          setDragTarget({
            type: 'obj_scale',
            id: selObj.id,
            cx: box.cx,
            cy: box.cy,
            startDist,
            origScale: selObj.scale,
          });
          return;
        }
      }
    }

    // 1. A-H-C trajectory control handles
    if (project.guides.config.showParabola && !project.guides.config.linesHiddenOnly) {
      for (const fx of project.fx) {
        if (fx.space !== 'projectile' || !fx.trajectory) continue;
        for (const key of ['a', 'h', 'c'] as const) {
          const [px, py] = fx.trajectory[key];
          if (Math.hypot(pt.x - px, pt.y - py) < 16) {
            onSelectFx(fx.id);
            onSelectObject(null);
            setDragTarget({ type: 'traj', fxId: fx.id, pointKey: key });
            return;
          }
        }
      }
    }

    // 2. Active FX hitbox
    for (const fx of [...frame.fx].reverse()) {
      if (!fx.visible || fx.space === 'projectile') continue;
      if (Math.abs(pt.x - fx.x) < 60 && Math.abs(pt.y - fx.y) < 60) {
        onSelectFx(fx.id);
        onSelectObject(null);
        setDragTarget({ type: 'fx_world', id: fx.id, offsetX: pt.x - fx.x, offsetY: pt.y - fx.y });
        return;
      }
    }

    // 3. Character / monster hitbox (reverse z-order)
    const sortedObjs = [...frame.objects].filter((o) => o.visible).sort((a, b) => b.z - a.z);
    for (const obj of sortedObjs) {
      const box = getObjectSelectionBox(obj);
      const dx = pt.x - box.cx;
      const dy = pt.y - box.cy;
      const lx = dx * Math.cos(-box.rotationRad) - dy * Math.sin(-box.rotationRad);
      const ly = dx * Math.sin(-box.rotationRad) + dy * Math.cos(-box.rotationRad);
      if (Math.abs(lx) <= box.halfW + 10 && Math.abs(ly) <= box.halfH + 10) {
        onSelectObject(obj.id);
        onSelectFx(null);
        const sceneObj = project.objects.find((o) => o.id === obj.id);
        if (!sceneObj?.locked) {
          setDragTarget({ type: 'obj', id: obj.id, offsetX: pt.x - obj.x, offsetY: pt.y - obj.y });
        }
        return;
      }
    }
  };

  const snapYToGrounds = (rawY: number): number => {
    const gy1 = project.stage.ground_y ?? 620;
    const gy2 = project.stage.ground_y_2 ?? 500;
    if (Math.abs(rawY - gy1) < 10) return gy1;
    if (Math.abs(rawY - gy2) < 10) return gy2;
    return Math.round(rawY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = clientToStage(e.clientX, e.clientY);
    setCursorStagePos({ x: Math.round(pt.x), y: Math.round(pt.y) });

    if (!dragTarget) {
      const h = detectHandleHover(pt);
      if (h.kind === 'rotate') setHoverCursor('cursor-alias');
      else if (h.kind === 'scale') setHoverCursor('cursor-nwse-resize');
      else setHoverCursor('cursor-default');
      return;
    }

    if (dragTarget.type === 'obj') {
      const snapY = snapYToGrounds(pt.y - dragTarget.offsetY);
      onMoveObject(dragTarget.id, { x: Math.round(pt.x - dragTarget.offsetX), y: snapY }, false);
    } else if (dragTarget.type === 'obj_scale') {
      const dist = Math.max(8, Math.hypot(pt.x - dragTarget.cx, pt.y - dragTarget.cy));
      const nextScale = Math.max(0.1, Math.min(8, Math.round((dragTarget.origScale * (dist / dragTarget.startDist)) * 1000) / 1000));
      onScaleObject(dragTarget.id, nextScale, false);
    } else if (dragTarget.type === 'obj_rotate') {
      const rad = Math.atan2(pt.y - dragTarget.cy, pt.x - dragTarget.cx) + Math.PI / 2;
      const deg = ((Math.round((rad * 180) / Math.PI) % 360) + 360) % 360;
      onRotateObject(dragTarget.id, deg, false);
    } else if (dragTarget.type === 'fx_world') {
      onMoveFx(
        dragTarget.id,
        { x: Math.round(pt.x - dragTarget.offsetX), y: Math.round(pt.y - dragTarget.offsetY) },
        false
      );
    } else if (dragTarget.type === 'traj') {
      onMoveTrajectoryPoint(
        dragTarget.fxId,
        dragTarget.pointKey,
        [Math.round(pt.x), Math.round(pt.y)],
        false
      );
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = clientToStage(e.clientX, e.clientY);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!dragTarget) return;

    if (dragTarget.type === 'obj') {
      const snapY = snapYToGrounds(pt.y - dragTarget.offsetY);
      onMoveObject(dragTarget.id, { x: Math.round(pt.x - dragTarget.offsetX), y: snapY }, true);
    } else if (dragTarget.type === 'obj_scale') {
      const dist = Math.max(8, Math.hypot(pt.x - dragTarget.cx, pt.y - dragTarget.cy));
      const nextScale = Math.max(0.1, Math.min(8, Math.round((dragTarget.origScale * (dist / dragTarget.startDist)) * 1000) / 1000));
      onScaleObject(dragTarget.id, nextScale, true);
    } else if (dragTarget.type === 'obj_rotate') {
      const rad = Math.atan2(pt.y - dragTarget.cy, pt.x - dragTarget.cx) + Math.PI / 2;
      const deg = ((Math.round((rad * 180) / Math.PI) % 360) + 360) % 360;
      onRotateObject(dragTarget.id, deg, true);
    } else if (dragTarget.type === 'fx_world') {
      onMoveFx(
        dragTarget.id,
        { x: Math.round(pt.x - dragTarget.offsetX), y: Math.round(pt.y - dragTarget.offsetY) },
        true
      );
    } else if (dragTarget.type === 'traj') {
      onMoveTrajectoryPoint(
        dragTarget.fxId,
        dragTarget.pointKey,
        [Math.round(pt.x), Math.round(pt.y)],
        true
      );
    }
    setDragTarget(null);
  };

  // Drag-and-drop from Asset Library: ONLY accept assets (objects), REJECT actions!
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    const types = Array.from(e.dataTransfer.types);
    if (types.includes('application/x-ffrs-action')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
      setDropState('reject');
      return;
    }
    if (types.includes('application/x-ffrs-asset')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setDropState('accept');
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    setDropState('none');
    if (e.dataTransfer.getData('application/x-ffrs-action')) {
      e.preventDefault();
      onRejectActionDrop?.();
      return;
    }
    const raw = e.dataTransfer.getData('application/x-ffrs-asset');
    if (!raw) return;
    e.preventDefault();
    try {
      const payload = JSON.parse(raw) as { assetId: string; kind: ObjectKind };
      const pt = clientToStage(e.clientX, e.clientY);
      const clampedX = Math.max(40, Math.min(project.stage.width - 40, Math.round(pt.x)));
      const clampedY = Math.max(40, Math.min(project.stage.height - 20, Math.round(pt.y)));
      onDropAssetToStage(payload.assetId, payload.kind, { x: clampedX, y: clampedY });
    } catch {
      // ignore invalid drag payload
    }
  };

  return (
    <div
      className="flex-1 min-w-0 flex flex-col h-full min-h-0 bg-[#0b0d10]"
      onDragOver={handleDragOver}
      onDragLeave={() => setDropState('none')}
      onDrop={handleDrop}
    >
      {/* Top Mode Bar: 舞台 1280x720 <-> 动画编辑 */}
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
            <span>舞台 {project.stage.width}×{project.stage.height}</span>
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
          {cursorStagePos && (
            <span className="ml-2 text-[11px] text-slate-500 font-mono-num">
              ({cursorStagePos.x}, {cursorStagePos.y})
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleLinesHiddenOnly}
          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded whitespace-nowrap shrink-0 border transition-colors ${
            project.guides.config.linesHiddenOnly
              ? 'bg-[#232833] border-blue-500/50 text-blue-300'
              : 'bg-[#1c2028] border-[#2e3440] text-slate-300 hover:text-white'
          }`}
          aria-label="仅隐藏辅助线，保留角色"
        >
          {project.guides.config.linesHiddenOnly ? (
            <>
              <EyeOff className="w-3.5 h-3.5" />
              <span>显示辅助线</span>
            </>
          ) : (
            <>
              <Eye className="w-3.5 h-3.5" />
              <span>隐藏辅助线</span>
            </>
          )}
        </button>
      </div>

      {/* Centered 16:9 (1280x720) stage viewport */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-3 overflow-hidden relative">
        <div className="relative w-full h-full flex items-center justify-center">
          <canvas
            ref={canvasRef}
            width={project.stage.width}
            height={project.stage.height}
            tabIndex={0}
            data-testid="stage-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => {
              setCursorStagePos(null);
              setHoverCursor('cursor-default');
            }}
            className={`max-w-full max-h-full aspect-video rounded border shadow-2xl touch-none outline-none transition-colors ${
              dropState === 'accept'
                ? 'border-blue-500 ring-2 ring-blue-500/40'
                : dropState === 'reject'
                ? 'border-red-500 ring-2 ring-red-500/40'
                : 'border-[#262b35]'
            } ${dragTarget ? 'cursor-grabbing' : hoverCursor}`}
          />
          {dropState === 'accept' && (
            <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 px-3 py-1 rounded bg-blue-950/90 border border-blue-400/60 text-xs text-blue-100 whitespace-nowrap">
              松开以将资产放入舞台（默认生成 0 秒待机片段）
            </div>
          )}
          {dropState === 'reject' && (
            <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 px-3 py-1 rounded bg-red-950/90 border border-red-400/60 text-xs text-red-100 whitespace-nowrap">
              动作/片段不能直接拖入舞台，请拖到下方进度条
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
