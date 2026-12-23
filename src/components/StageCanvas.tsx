import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  EyeOff,
  MousePointer2,
  Move,
  Slash,
  AlertTriangle,
  Copy,
  CheckCircle2,
} from 'lucide-react';
import type { EvaluatedStageFrame, Point2D, WorkshopProject } from '../types/project';
import { stagePointToCell } from '../core/evaluator';
import { type ImageCache, renderStageToCanvas } from '../core/stageRenderer';

export type StageTool = 'select' | 'patch_foot' | 'patch_weapon';

interface StageCanvasProps {
  project: WorkshopProject;
  frame: EvaluatedStageFrame;
  imageCache: ImageCache;
  tool: StageTool;
  setTool: (tool: StageTool) => void;
  selectedObjectId: string | null;
  selectedFxId: string | null;
  onSelectObject: (id: string | null) => void;
  onSelectFx: (id: string | null) => void;
  onMoveObject: (objectId: string, pos: Point2D, commit: boolean) => void;
  onMoveFx: (fxId: string, pos: Point2D, commit: boolean) => void;
  onMoveTrajectoryPoint: (fxId: string, key: 'a' | 'h' | 'c', pos: [number, number], commit: boolean) => void;
  onPatchFoot: (assetId: string, actionName: string, frameIdx: number, footPoints: Point2D[], commit: boolean) => void;
  onPatchWeapon: (assetId: string, actionName: string, frameIdx: number, line: [Point2D, Point2D], commit: boolean) => void;
  onCopyManualToNeighbor: (scope: 'next' | 'all') => void;
  onToggleLinesHiddenOnly: () => void;
  onJumpNextIssue: () => void;
  totalIssues: number;
}

type DragTarget =
  | { type: 'obj'; id: string; offsetX: number; offsetY: number }
  | { type: 'fx_world'; id: string; offsetX: number; offsetY: number }
  | { type: 'traj'; fxId: string; pointKey: 'a' | 'h' | 'c' }
  | { type: 'foot'; objId: string; pointIdx: number }
  | { type: 'weapon'; objId: string; pointIdx: 0 | 1 };

export const StageCanvas: React.FC<StageCanvasProps> = ({
  project,
  frame,
  imageCache,
  tool,
  setTool,
  selectedObjectId,
  selectedFxId,
  onSelectObject,
  onSelectFx,
  onMoveObject,
  onMoveFx,
  onMoveTrajectoryPoint,
  onPatchFoot,
  onPatchWeapon,
  onCopyManualToNeighbor,
  onToggleLinesHiddenOnly,
  onJumpNextIssue,
  totalIssues,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);
  const [weaponDraftStart, setWeaponDraftStart] = useState<Point2D | null>(null);
  const [cursorStagePos, setCursorStagePos] = useState<Point2D | null>(null);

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

  const clientToStage = (e: React.PointerEvent<HTMLCanvasElement>): Point2D => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = project.stage.width / rect.width;
    const scaleY = project.stage.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = clientToStage(e);
    e.currentTarget.setPointerCapture(e.pointerId);

    // 1. Direct manual foot patching mode
    if (tool === 'patch_foot' && selectedObjectId) {
      const obj = frame.objects.find((o) => o.id === selectedObjectId);
      if (obj && obj.actionName) {
        const existingIdx = obj.footStagePoints.findIndex(
          (fp) => Math.hypot(fp.x - pt.x, fp.y - pt.y) < 18
        );
        const cellPt = stagePointToCell(pt, obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
        if (existingIdx >= 0) {
          setDragTarget({ type: 'foot', objId: obj.id, pointIdx: existingIdx });
          return;
        }
        // Convert existing stage points back to cell points, update nearest or append up to 2
        const currentCells = obj.footStagePoints.map((fp) =>
          stagePointToCell(fp, obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0)
        );
        let nextCells: Point2D[];
        if (currentCells.length < 2) {
          nextCells = [...currentCells, { x: Math.round(cellPt.x), y: Math.round(cellPt.y) }];
        } else {
          const d0 = Math.hypot(obj.footStagePoints[0].x - pt.x, obj.footStagePoints[0].y - pt.y);
          const d1 = Math.hypot(obj.footStagePoints[1].x - pt.x, obj.footStagePoints[1].y - pt.y);
          nextCells = [...currentCells];
          nextCells[d0 <= d1 ? 0 : 1] = { x: Math.round(cellPt.x), y: Math.round(cellPt.y) };
        }
        onPatchFoot(obj.assetId, obj.actionName, obj.sourceFrame, nextCells, true);
        return;
      }
    }

    // 2. Direct manual weapon midline patching mode (drag 2 endpoints)
    if (tool === 'patch_weapon' && selectedObjectId) {
      const obj = frame.objects.find((o) => o.id === selectedObjectId);
      if (obj && obj.actionName) {
        if (obj.weaponStageLine) {
          const d0 = Math.hypot(obj.weaponStageLine[0].x - pt.x, obj.weaponStageLine[0].y - pt.y);
          const d1 = Math.hypot(obj.weaponStageLine[1].x - pt.x, obj.weaponStageLine[1].y - pt.y);
          if (d0 < 18) {
            setDragTarget({ type: 'weapon', objId: obj.id, pointIdx: 0 });
            return;
          }
          if (d1 < 18) {
            setDragTarget({ type: 'weapon', objId: obj.id, pointIdx: 1 });
            return;
          }
        }
        const cellStart = stagePointToCell(pt, obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
        setWeaponDraftStart({ x: Math.round(cellStart.x), y: Math.round(cellStart.y) });
        return;
      }
    }

    // 3. Check A-H-C trajectory control handles first (easy grabbing)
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

    // 4. Check existing foot / weapon handle drag even in select mode
    if (!project.guides.config.linesHiddenOnly && selectedObjectId) {
      const selObj = frame.objects.find((o) => o.id === selectedObjectId && o.visible);
      if (selObj && selObj.actionName) {
        const footIdx = selObj.footStagePoints.findIndex(
          (fp) => Math.hypot(fp.x - pt.x, fp.y - pt.y) < 14
        );
        if (footIdx >= 0) {
          setDragTarget({ type: 'foot', objId: selObj.id, pointIdx: footIdx });
          return;
        }
        if (selObj.weaponStageLine) {
          if (Math.hypot(selObj.weaponStageLine[0].x - pt.x, selObj.weaponStageLine[0].y - pt.y) < 14) {
            setDragTarget({ type: 'weapon', objId: selObj.id, pointIdx: 0 });
            return;
          }
          if (Math.hypot(selObj.weaponStageLine[1].x - pt.x, selObj.weaponStageLine[1].y - pt.y) < 14) {
            setDragTarget({ type: 'weapon', objId: selObj.id, pointIdx: 1 });
            return;
          }
        }
      }
    }

    // 5. Check active FX hitbox
    for (const fx of [...frame.fx].reverse()) {
      if (!fx.visible || fx.space === 'projectile') continue;
      if (Math.abs(pt.x - fx.x) < 60 && Math.abs(pt.y - fx.y) < 60) {
        onSelectFx(fx.id);
        onSelectObject(null);
        setDragTarget({ type: 'fx_world', id: fx.id, offsetX: pt.x - fx.x, offsetY: pt.y - fx.y });
        return;
      }
    }

    // 6. Check character / monster hitbox (reverse z-order)
    const sortedObjs = [...frame.objects].filter((o) => o.visible).sort((a, b) => b.z - a.z);
    for (const obj of sortedObjs) {
      if (
        pt.x >= obj.x - 85 * obj.scale &&
        pt.x <= obj.x + 85 * obj.scale &&
        pt.y >= obj.y - 185 * obj.scale &&
        pt.y <= obj.y + 18 * obj.scale
      ) {
        onSelectObject(obj.id);
        onSelectFx(null);
        setDragTarget({ type: 'obj', id: obj.id, offsetX: pt.x - obj.x, offsetY: pt.y - obj.y });
        return;
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = clientToStage(e);
    setCursorStagePos({ x: Math.round(pt.x), y: Math.round(pt.y) });

    if (weaponDraftStart && selectedObjectId) {
      const obj = frame.objects.find((o) => o.id === selectedObjectId);
      if (obj && obj.actionName) {
        const cellEnd = stagePointToCell(pt, obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
        onPatchWeapon(
          obj.assetId,
          obj.actionName,
          obj.sourceFrame,
          [weaponDraftStart, { x: Math.round(cellEnd.x), y: Math.round(cellEnd.y) }],
          false
        );
      }
      return;
    }

    if (!dragTarget) return;

    if (dragTarget.type === 'obj') {
      const snapY =
        Math.abs(pt.y - dragTarget.offsetY - project.stage.ground_y) < 10
          ? project.stage.ground_y
          : Math.round(pt.y - dragTarget.offsetY);
      onMoveObject(
        dragTarget.id,
        { x: Math.round(pt.x - dragTarget.offsetX), y: snapY },
        false
      );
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
    } else if (dragTarget.type === 'foot') {
      const obj = frame.objects.find((o) => o.id === dragTarget.objId);
      if (obj && obj.actionName) {
        const cellPt = stagePointToCell(pt, obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
        const nextCells = obj.footStagePoints.map((fp, i) =>
          i === dragTarget.pointIdx
            ? { x: Math.round(cellPt.x), y: Math.round(cellPt.y) }
            : (() => {
                const c = stagePointToCell(fp, obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
                return { x: Math.round(c.x), y: Math.round(c.y) };
              })()
        );
        onPatchFoot(obj.assetId, obj.actionName, obj.sourceFrame, nextCells, false);
      }
    } else if (dragTarget.type === 'weapon') {
      const obj = frame.objects.find((o) => o.id === dragTarget.objId);
      if (obj && obj.actionName && obj.weaponStageLine) {
        const cellPt = stagePointToCell(pt, obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
        const c0 = stagePointToCell(obj.weaponStageLine[0], obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
        const c1 = stagePointToCell(obj.weaponStageLine[1], obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
        const nextLine: [Point2D, Point2D] =
          dragTarget.pointIdx === 0
            ? [{ x: Math.round(cellPt.x), y: Math.round(cellPt.y) }, { x: Math.round(c1.x), y: Math.round(c1.y) }]
            : [{ x: Math.round(c0.x), y: Math.round(c0.y) }, { x: Math.round(cellPt.x), y: Math.round(cellPt.y) }];
        onPatchWeapon(obj.assetId, obj.actionName, obj.sourceFrame, nextLine, false);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = clientToStage(e);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (weaponDraftStart && selectedObjectId) {
      const obj = frame.objects.find((o) => o.id === selectedObjectId);
      if (obj && obj.actionName) {
        const cellEnd = stagePointToCell(pt, obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
        onPatchWeapon(
          obj.assetId,
          obj.actionName,
          obj.sourceFrame,
          [weaponDraftStart, { x: Math.round(cellEnd.x), y: Math.round(cellEnd.y) }],
          true
        );
      }
      setWeaponDraftStart(null);
      return;
    }

    if (dragTarget) {
      if (dragTarget.type === 'obj') {
        const snapY =
          Math.abs(pt.y - dragTarget.offsetY - project.stage.ground_y) < 10
            ? project.stage.ground_y
            : Math.round(pt.y - dragTarget.offsetY);
        onMoveObject(dragTarget.id, { x: Math.round(pt.x - dragTarget.offsetX), y: snapY }, true);
      } else if (dragTarget.type === 'fx_world') {
        onMoveFx(dragTarget.id, { x: Math.round(pt.x - dragTarget.offsetX), y: Math.round(pt.y - dragTarget.offsetY) }, true);
      } else if (dragTarget.type === 'traj') {
        onMoveTrajectoryPoint(dragTarget.fxId, dragTarget.pointKey, [Math.round(pt.x), Math.round(pt.y)], true);
      } else if (dragTarget.type === 'foot') {
        const obj = frame.objects.find((o) => o.id === dragTarget.objId);
        if (obj && obj.actionName) {
          const cellPt = stagePointToCell(pt, obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
          const nextCells = obj.footStagePoints.map((fp, i) =>
            i === dragTarget.pointIdx
              ? { x: Math.round(cellPt.x), y: Math.round(cellPt.y) }
              : (() => {
                  const c = stagePointToCell(fp, obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
                  return { x: Math.round(c.x), y: Math.round(c.y) };
                })()
          );
          onPatchFoot(obj.assetId, obj.actionName, obj.sourceFrame, nextCells, true);
        }
      } else if (dragTarget.type === 'weapon') {
        const obj = frame.objects.find((o) => o.id === dragTarget.objId);
        if (obj && obj.actionName && obj.weaponStageLine) {
          const cellPt = stagePointToCell(pt, obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
          const c0 = stagePointToCell(obj.weaponStageLine[0], obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
          const c1 = stagePointToCell(obj.weaponStageLine[1], obj.anchor, { x: obj.x, y: obj.y }, obj.flip, obj.scale, 0, 0);
          const nextLine: [Point2D, Point2D] =
            dragTarget.pointIdx === 0
              ? [{ x: Math.round(cellPt.x), y: Math.round(cellPt.y) }, { x: Math.round(c1.x), y: Math.round(c1.y) }]
              : [{ x: Math.round(c0.x), y: Math.round(c0.y) }, { x: Math.round(cellPt.x), y: Math.round(cellPt.y) }];
          onPatchWeapon(obj.assetId, obj.actionName, obj.sourceFrame, nextLine, true);
        }
      }
      setDragTarget(null);
    }
  };

  const hasWarning = frame.warnings.length > 0;
  const selectedObj = frame.objects.find((o) => o.id === selectedObjectId);

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0d0f13]">
      {/* Stage toolbar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#161920] border-b border-[#262b35] shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setTool('select')}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded whitespace-nowrap shrink-0 transition-colors ${
              tool === 'select'
                ? 'bg-blue-600 text-white'
                : 'text-slate-300 hover:bg-[#232833]'
            }`}
            aria-label="选择与移动对象工具"
          >
            <MousePointer2 className="w-3.5 h-3.5" />
            <span>选择/移动</span>
          </button>
          <button
            type="button"
            onClick={() => setTool('patch_foot')}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded whitespace-nowrap shrink-0 transition-colors ${
              tool === 'patch_foot'
                ? 'bg-cyan-600 text-white'
                : 'text-cyan-300 hover:bg-[#232833]'
            }`}
            aria-label="手工补脚点工具"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>补脚点</span>
          </button>
          <button
            type="button"
            onClick={() => setTool('patch_weapon')}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded whitespace-nowrap shrink-0 transition-colors ${
              tool === 'patch_weapon'
                ? 'bg-fuchsia-600 text-white'
                : 'text-fuchsia-300 hover:bg-[#232833]'
            }`}
            aria-label="手工补武器中线工具"
          >
            <Slash className="w-3.5 h-3.5" />
            <span>补武器线</span>
          </button>

          {selectedObj && (tool !== 'select' || selectedObj.guideStatus === 'manual') && (
            <>
              <span className="h-4 w-px bg-[#2c3340] mx-1" />
              <button
                type="button"
                onClick={() => onCopyManualToNeighbor('next')}
                className="flex items-center gap-1 px-2 py-1 text-xs text-slate-300 hover:bg-[#232833] rounded whitespace-nowrap shrink-0"
                title="将当前帧手工锚点复制到下一帧"
              >
                <Copy className="w-3 h-3" />
                <span>复制到下帧</span>
              </button>
              <button
                type="button"
                onClick={() => onCopyManualToNeighbor('all')}
                className="flex items-center gap-1 px-2 py-1 text-xs text-slate-300 hover:bg-[#232833] rounded whitespace-nowrap shrink-0"
                title="将当前帧手工锚点复制到整段同动作"
              >
                <span>整段套用</span>
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {cursorStagePos && (
            <span className="text-[11px] font-mono-num text-slate-400 whitespace-nowrap shrink-0 hidden lg:inline">
              {cursorStagePos.x}, {cursorStagePos.y}
            </span>
          )}
          <button
            type="button"
            onClick={onJumpNextIssue}
            className={`flex items-center gap-1 px-2 py-1 text-xs rounded whitespace-nowrap shrink-0 transition-colors ${
              totalIssues > 0
                ? 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30'
                : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/25'
            }`}
            aria-label="跳转到下一个待补锚点帧"
          >
            {totalIssues > 0 ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>待补锚点 {totalIssues} 帧</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>全段锚点完整</span>
              </>
            )}
          </button>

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
                <span>仅隐藏辅助线</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Warning banner when current frame has missing/suspect anchors */}
      {hasWarning && !project.guides.config.linesHiddenOnly && (
        <div className="flex items-center justify-between gap-2 px-3 py-1 bg-amber-950/60 border-b border-amber-500/30 text-amber-200 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            <span className="truncate">
              当前帧「{frame.warnings[0].objectName} / {frame.warnings[0].actionName} #{frame.warnings[0].sourceFrame}」：{frame.warnings[0].reason}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                onSelectObject(frame.warnings[0].objectId);
                onSelectFx(null);
                setTool('patch_foot');
              }}
              className="px-2 py-0.5 text-[11px] bg-amber-500/20 hover:bg-amber-500/35 text-amber-100 rounded whitespace-nowrap"
            >
              立即补脚点
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectObject(frame.warnings[0].objectId);
                onSelectFx(null);
                setTool('patch_weapon');
              }}
              className="px-2 py-0.5 text-[11px] bg-fuchsia-500/20 hover:bg-fuchsia-500/35 text-fuchsia-100 rounded whitespace-nowrap"
            >
              补武器线
            </button>
          </div>
        </div>
      )}

      {/* Centered 16:9 (1280x720) stage viewport */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-3 overflow-hidden relative">
        <div className="relative w-full h-full flex items-center justify-center">
          <canvas
            ref={canvasRef}
            width={project.stage.width}
            height={project.stage.height}
            data-testid="stage-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => setCursorStagePos(null)}
            className={`max-w-full max-h-full aspect-video rounded border border-[#2b313d] shadow-2xl touch-none ${
              tool === 'patch_foot' || tool === 'patch_weapon'
                ? 'cursor-crosshair'
                : dragTarget
                ? 'cursor-grabbing'
                : 'cursor-default'
            }`}
          />
          {tool !== 'select' && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded bg-black/80 text-xs text-slate-200 border border-slate-600/50 flex items-center gap-1.5 whitespace-nowrap">
              <Move className="w-3.5 h-3.5 text-cyan-400" />
              {tool === 'patch_foot'
                ? '点击或拖动舞台补 1–2 个青色脚点（自动写入 guides.manual，不覆盖原数据）'
                : '在舞台上按住拖动绘制 2 个品红色武器中线端点'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
