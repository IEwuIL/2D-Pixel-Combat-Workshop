import type { ActionCell, ActionDefinition } from '../types/project';

/** Minimum allowed cell duration in seconds (1ms) */
export const MIN_CELL_DURATION_S = 0.001;

/** Round seconds to 6 decimal places (0.000001s precision) so 1/6s and 1/60s do not drift across frames */
export function roundSec(val: number): number {
  if (!Number.isFinite(val)) return MIN_CELL_DURATION_S;
  return Math.max(MIN_CELL_DURATION_S, Math.round(val * 1_000_000) / 1_000_000);
}

/** Convert FPS to default per-cell duration in seconds (rounded to 4 decimals) */
export function fpsToCellDurationS(fps: number): number {
  const safeFps = fps > 0 && Number.isFinite(fps) ? fps : 30;
  return roundSec(1 / safeFps);
}

/**
 * Return authoritative cell array for an action.
 * Backward compatible: legacy actions with only fps + frames auto-derive duration_s = 1 / fps
 * without dropping any frame.
 */
export function normalizeActionCells(action: ActionDefinition | undefined): ActionCell[] {
  if (!action) return [];
  if (Array.isArray(action.cells) && action.cells.length > 0) {
    return action.cells.map((c, idx) => ({
      id: c.id || `cell_${idx}`,
      frame: Math.max(0, Math.min(Math.max(0, action.frameCount - 1), Math.floor(c.frame))),
      duration_s: roundSec(c.duration_s),
    }));
  }

  // Legacy fallback: derive from frames[].duration_s or 1/action.fps
  const fallbackDur = fpsToCellDurationS(action.fps);
  const count = Math.max(1, action.frameCount || action.frames?.length || 1);
  return Array.from({ length: count }, (_, i) => ({
    id: `cell_${i}`,
    frame: i,
    duration_s: roundSec(action.frames?.[i]?.duration_s ?? fallbackDur),
  }));
}

/** Total real-time duration of an action in seconds = sum of all cell duration_s */
export function getActionTotalDurationS(action: ActionDefinition | undefined): number {
  const cells = normalizeActionCells(action);
  if (cells.length === 0) return 0;
  const sum = cells.reduce((acc, c) => acc + c.duration_s, 0);
  return Math.round(sum * 1_000_000) / 1_000_000;
}

/**
 * Sample which cell & frame is active at elapsed real-time `localTimeS` (seconds).
 * Independent of preview FPS / export FPS!
 */
export function sampleActionCellAtTime(
  action: ActionDefinition | undefined,
  localTimeS: number,
  speed = 1,
  loop = false,
  holdLastFrame = true
): { cellIndex: number; frameIndex: number; cellDurationS: number; totalDurationS: number } {
  const cells = normalizeActionCells(action);
  if (cells.length === 0) {
    return { cellIndex: 0, frameIndex: 0, cellDurationS: 1 / 30, totalDurationS: 1 / 30 };
  }

  const totalDurationS = cells.reduce((acc, c) => acc + c.duration_s, 0);
  const safeTotal = Math.max(MIN_CELL_DURATION_S, totalDurationS);
  const spd = speed > 0 && Number.isFinite(speed) ? speed : 1;
  const scaled = Math.max(0, localTimeS) * spd;

  if (localTimeS < 0) {
    return {
      cellIndex: 0,
      frameIndex: cells[0].frame,
      cellDurationS: cells[0].duration_s,
      totalDurationS: Math.round(safeTotal * 1_000_000) / 1_000_000,
    };
  }

  let t = scaled;
  if (loop) {
    t = scaled % safeTotal;
  } else if (scaled >= safeTotal) {
    const lastIdx = holdLastFrame ? cells.length - 1 : cells.length - 1;
    return {
      cellIndex: lastIdx,
      frameIndex: cells[lastIdx].frame,
      cellDurationS: cells[lastIdx].duration_s,
      totalDurationS: Math.round(safeTotal * 1_000_000) / 1_000_000,
    };
  }

  let accum = 0;
  for (let i = 0; i < cells.length; i++) {
    accum += cells[i].duration_s;
    // Small epsilon (0.01ms) avoids boundary flicker from 1/6s or 1/60s rounding vs output frames
    if (t < accum - 1e-5 || i === cells.length - 1) {
      return {
        cellIndex: i,
        frameIndex: cells[i].frame,
        cellDurationS: cells[i].duration_s,
        totalDurationS: Math.round(safeTotal * 1_000_000) / 1_000_000,
      };
    }
  }

  const last = cells[cells.length - 1];
  return {
    cellIndex: cells.length - 1,
    frameIndex: last.frame,
    cellDurationS: last.duration_s,
    totalDurationS: Math.round(safeTotal * 1_000_000) / 1_000_000,
  };
}

/** Update a single cell's duration_s without touching any other cell or FPS */
export function updateCellDuration(
  action: ActionDefinition,
  cellIndex: number,
  durationS: number
): ActionDefinition {
  const cells = normalizeActionCells(action);
  if (cellIndex < 0 || cellIndex >= cells.length) return action;
  const nextCells = cells.map((c, idx) =>
    idx === cellIndex ? { ...c, duration_s: roundSec(durationS) } : c
  );
  return {
    ...action,
    cells: nextCells,
  };
}

/** Duplicate a cell (frame reference + duration_s together) right after cellIndex */
export function duplicateActionCell(action: ActionDefinition, cellIndex: number): ActionDefinition {
  const cells = normalizeActionCells(action);
  if (cellIndex < 0 || cellIndex >= cells.length) return action;
  const src = cells[cellIndex];
  const copy: ActionCell = {
    id: `cell_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    frame: src.frame,
    duration_s: src.duration_s,
  };
  const nextCells = [...cells.slice(0, cellIndex + 1), copy, ...cells.slice(cellIndex + 1)];
  return {
    ...action,
    cells: nextCells,
  };
}

/** Remove a cell (always keeping at least 1 cell) */
export function deleteActionCell(action: ActionDefinition, cellIndex: number): ActionDefinition {
  const cells = normalizeActionCells(action);
  if (cells.length <= 1 || cellIndex < 0 || cellIndex >= cells.length) return action;
  return {
    ...action,
    cells: cells.filter((_, idx) => idx !== cellIndex),
  };
}

/** Explicit batch action: reset all cells (or selected indices) to 1 / targetFps */
export function recalcCellsToFps(
  action: ActionDefinition,
  targetFps: number,
  selectedIndices?: number[]
): ActionDefinition {
  const cells = normalizeActionCells(action);
  const dur = fpsToCellDurationS(targetFps);
  const selSet = selectedIndices ? new Set(selectedIndices) : null;
  const nextCells = cells.map((c, idx) =>
    !selSet || selSet.has(idx) ? { ...c, duration_s: dur } : c
  );
  return {
    ...action,
    cells: nextCells,
  };
}

/**
 * Count how many output video frames a given action cell occupies at `outputFps`.
 * Used for deterministic verification (e.g. 0.6667s = 20 frames @30fps, 40 frames @60fps).
 */
export function sampleActionOutputFrames(
  action: ActionDefinition,
  outputFps: number
): number[] {
  const totalS = getActionTotalDurationS(action);
  const totalFrames = Math.round(totalS * outputFps);
  const frames: number[] = [];
  for (let f = 0; f < totalFrames; f++) {
    const t = f / outputFps;
    frames.push(sampleActionCellAtTime(action, t, 1, false, true).frameIndex);
  }
  return frames;
}
