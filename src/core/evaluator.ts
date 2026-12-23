import type {
  ActionDefinition,
  EasingMode,
  EvaluatedFxState,
  EvaluatedObjectState,
  EvaluatedStageFrame,
  GuideFramePoints,
  GuidePointsMap,
  Point2D,
  ProjectileTrajectory,
  TimelineClip,
  TimelineEvent,
  WorkshopProject,
} from '../types/project';
import { normalizeActionCells, sampleActionCellAtTime } from './timeModel';

/** Clamp number between min and max */
export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/** Round to 4 decimals for stable JSON and time math */
export function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

/** Snap a timestamp to the nearest 30fps (or project fps) frame boundary */
export function snapTimeToFrame(t: number, fps: number): number {
  if (fps <= 0) return t;
  const frame = Math.round(t * fps);
  return round4(frame / fps);
}

/** Format seconds into MM:SS.cc */
export function formatTimecode(t: number): string {
  const safe = Math.max(0, t);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100 + 1e-6);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/** Compute easing factor u in [0, 1] */
export function applyEasing(u: number, mode: EasingMode = 'linear'): number {
  const t = clamp(u, 0, 1);
  switch (mode) {
    case 'step':
      return t >= 1 ? 1 : 0;
    case 'easeIn':
      return t * t;
    case 'easeOut':
      return 1 - (1 - t) * (1 - t);
    case 'easeInOut':
      return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    case 'linear':
    case 'parabola':
    default:
      return t;
  }
}

/**
 * Compute quadratic ballistic parabola parameters from A (start), H (apex), C (end), tf (duration).
 * Returns exact vx, vy, g so Godot can integrate p(t) = A + [vx*t, vy*t + 0.5*g*t^2].
 * Also fits a quadratic curve passing through A at u=0, H at u=0.5, and C at u=1.
 */
export function computeParabolaBallistics(traj: ProjectileTrajectory): {
  vx: number;
  vy: number;
  g: number;
} {
  const tf = Math.max(0.01, traj.tf);
  const [ax, ay] = traj.a;
  const [, hy] = traj.h;
  const [cx, cy] = traj.c;
  const vx = (cx - ax) / tf;
  // Lagrange quadratic interpolation through (0, ay), (0.5, hy), (1, cy):
  // y(u) = ay + (-3*ay + 4*hy - cy)*u + (2*ay - 4*hy + 2*cy)*u^2
  // Matching vy*t + 0.5*g*t^2 with u = t/tf:
  const vy = (-3 * ay + 4 * hy - cy) / tf;
  const g = (2 * (2 * ay - 4 * hy + 2 * cy)) / (tf * tf);
  return {
    vx: round4(vx),
    vy: round4(vy),
    g: round4(g),
  };
}

/**
 * Sample A-H-C parabola at normalized progress u in [0, 1].
 * Guaranteed to pass through A (u=0), H (u=0.5), C (u=1).
 */
export function sampleParabola(traj: ProjectileTrajectory, u: number): Point2D {
  const s = clamp(u, 0, 1);
  const [ax, ay] = traj.a;
  const [hx, hy] = traj.h;
  const [cx, cy] = traj.c;
  // Quadratic Lagrange basis at u0=0, u1=0.5, u2=1
  const l0 = (1 - s) * (1 - 2 * s);
  const l1 = 4 * s * (1 - s);
  const l2 = s * (2 * s - 1);
  return {
    x: l0 * ax + l1 * hx + l2 * cx,
    y: l0 * ay + l1 * hy + l2 * cy,
  };
}

/** Transform a cell-local point into stage coordinates respecting anchor, scale, flip, and xFix/yFix */
export function cellPointToStage(
  cellPt: Point2D,
  anchor: Point2D,
  stagePos: Point2D,
  flip: boolean,
  scale: number,
  xFix = 0,
  yFix = 0
): Point2D {
  const dx = (cellPt.x - anchor.x) * (flip ? -1 : 1) * scale;
  const dy = (cellPt.y - anchor.y) * scale;
  return {
    x: stagePos.x + dx + xFix,
    y: stagePos.y + dy + yFix,
  };
}

/** Inverse transform: stage coordinate back to cell-local pixel coordinate (for manual anchor dragging!) */
export function stagePointToCell(
  stagePt: Point2D,
  anchor: Point2D,
  stagePos: Point2D,
  flip: boolean,
  scale: number,
  xFix = 0,
  yFix = 0
): Point2D {
  const safeScale = scale === 0 ? 1 : scale;
  const localDx = (stagePt.x - stagePos.x - xFix) / safeScale;
  const localDy = (stagePt.y - stagePos.y - yFix) / safeScale;
  return {
    x: anchor.x + (flip ? -localDx : localDx),
    y: anchor.y + localDy,
  };
}

/** Interpolate object position from track keyframes */
export function evaluatePositionTrack(
  track: WorkshopProject['tracks'][string] | undefined,
  fallbackPos: Point2D,
  t: number
): Point2D {
  const keys = track?.pos;
  if (!keys || keys.length === 0) return { ...fallbackPos };
  const sorted = [...keys].sort((a, b) => a.t - b.t);
  if (t <= sorted[0].t) return { x: sorted[0].x, y: sorted[0].y };
  const last = sorted[sorted.length - 1];
  if (t >= last.t) return { x: last.x, y: last.y };

  for (let i = 0; i < sorted.length - 1; i++) {
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (t >= k0.t && t <= k1.t) {
      const span = k1.t - k0.t;
      if (span <= 1e-6) return { x: k1.x, y: k1.y };
      const rawU = (t - k0.t) / span;
      const mode = k0.easing ?? 'linear';
      if (mode === 'step') {
        return { x: k0.x, y: k0.y };
      }
      if (mode === 'parabola') {
        const apexOffset = k0.apexOffset ?? -70;
        const arcY = 4 * rawU * (1 - rawU) * apexOffset;
        return {
          x: k0.x + (k1.x - k0.x) * rawU,
          y: k0.y + (k1.y - k0.y) * rawU + arcY,
        };
      }
      const u = applyEasing(rawU, mode);
      return {
        x: k0.x + (k1.x - k0.x) * u,
        y: k0.y + (k1.y - k0.y) * u,
      };
    }
  }
  return { x: last.x, y: last.y };
}

/** Evaluate boolean step track (flip / visible) */
export function evaluateStepBool<T extends { t: number }>(
  keys: T[] | undefined,
  selector: (item: T) => boolean,
  fallback: boolean,
  t: number
): boolean {
  if (!keys || keys.length === 0) return fallback;
  const sorted = [...keys].sort((a, b) => a.t - b.t);
  let value = fallback;
  for (const k of sorted) {
    if (k.t <= t + 1e-6) value = selector(k);
    else break;
  }
  return value;
}

/** Evaluate numeric step track (z-order) */
export function evaluateStepNumber<T extends { t: number }>(
  keys: T[] | undefined,
  selector: (item: T) => number,
  fallback: number,
  t: number
): number {
  if (!keys || keys.length === 0) return fallback;
  const sorted = [...keys].sort((a, b) => a.t - b.t);
  let value = fallback;
  for (const k of sorted) {
    if (k.t <= t + 1e-6) value = selector(k);
    else break;
  }
  return value;
}

/** Compute effective time after applying hitstop freeze windows */
export function computeEffectiveTime(
  t: number,
  events: TimelineEvent[]
): { effectiveTime: number; inHitstop: boolean } {
  const hitstops = events
    .filter((e) => e.type === 'hitstop' && (e.duration ?? 0) > 0)
    .sort((a, b) => a.t - b.t);

  let inHitstop = false;
  let freezeAccum = 0;

  for (const hs of hitstops) {
    const dur = hs.duration ?? 0;
    if (t >= hs.t && t < hs.t + dur) {
      inHitstop = true;
      return { effectiveTime: hs.t - freezeAccum, inHitstop };
    }
    if (t >= hs.t + dur) {
      freezeAccum += dur;
    }
  }
  return { effectiveTime: Math.max(0, t - freezeAccum), inHitstop };
}

/** Find active or held clip for an object at effective time t */
export function findActiveClip(
  clips: TimelineClip[],
  objectId: string,
  t: number
): TimelineClip | null {
  const objClips = clips
    .filter((c) => c.object === objectId)
    .sort((a, b) => a.t0 - b.t0);

  if (objClips.length === 0) return null;

  // Prefer clip directly covering time t (last started wins on overlap)
  let covering: TimelineClip | null = null;
  for (const clip of objClips) {
    if (t >= clip.t0 - 1e-6 && t <= clip.t1 + 1e-6) {
      covering = clip;
    }
  }
  if (covering) return covering;

  // Otherwise hold previous clip's last frame if requested
  let previous: TimelineClip | null = null;
  for (const clip of objClips) {
    if (clip.t1 < t) previous = clip;
  }
  if (previous && previous.holdLastFrame) {
    return previous;
  }

  // Before first clip, hold its first frame so object doesn't vanish unexpectedly
  return objClips[0];
}

/**
 * Map elapsed clip time to source action frame index.
 * Strictly maps source 60fps or 30fps actions onto the 30fps timeline by TIME (never 1:1 unless explicitly requested).
 */
export function computeSourceFrame(
  localTime: number,
  clipDuration: number,
  action: ActionDefinition | undefined,
  clipFps: number,
  speed: number,
  loop: boolean,
  frameMode: TimelineClip['frame_mode'],
  holdLastFrame: boolean
): number {
  return evaluateActiveCell(localTime, clipDuration, action, clipFps, speed, loop, frameMode, holdLastFrame).frameIndex;
}

/** Sample active cell index, frame index, and duration_s (authoritative real-time seconds model) */
export function evaluateActiveCell(
  localTime: number,
  clipDuration: number,
  action: ActionDefinition | undefined,
  clipFps: number,
  speed: number,
  loop: boolean,
  frameMode: TimelineClip['frame_mode'],
  holdLastFrame: boolean
): { cellIndex: number; frameIndex: number; cellDurationS: number } {
  const count = Math.max(1, action?.frameCount ?? 1);
  if (count <= 1 && !(action?.cells && action.cells.length > 1)) {
    return {
      cellIndex: 0,
      frameIndex: 0,
      cellDurationS: action?.cells?.[0]?.duration_s ?? 1 / Math.max(1, clipFps || action?.fps || 30),
    };
  }

  const safeDur = Math.max(0.001, clipDuration);
  const clampedLocal = Math.max(0, Math.min(localTime, safeDur));
  const spd = speed > 0 ? speed : 1;

  if (frameMode === 'fit_clip') {
    const cells = normalizeActionCells(action);
    const totalCells = Math.max(1, cells.length);
    const raw = (clampedLocal / safeDur) * spd * totalCells;
    const idx = loop
      ? ((Math.floor(raw) % totalCells) + totalCells) % totalCells
      : clamp(Math.floor(raw), 0, totalCells - 1);
    return {
      cellIndex: idx,
      frameIndex: cells[idx]?.frame ?? 0,
      cellDurationS: safeDur / totalCells,
    };
  }

  // Authoritative per-cell duration_s mode (used whenever mode is cell_durations OR action carries explicit cells!)
  if (frameMode === 'cell_durations' || (action?.cells && action.cells.length > 0)) {
    const sample = sampleActionCellAtTime(action, localTime, spd, loop, holdLastFrame);
    return {
      cellIndex: sample.cellIndex,
      frameIndex: sample.frameIndex,
      cellDurationS: sample.cellDurationS,
    };
  }

  // Legacy source_fps fallback
  if (localTime > clipDuration && holdLastFrame && !loop) {
    return { cellIndex: count - 1, frameIndex: count - 1, cellDurationS: 1 / Math.max(1, clipFps || 30) };
  }
  if (localTime < 0) {
    return { cellIndex: 0, frameIndex: 0, cellDurationS: 1 / Math.max(1, clipFps || 30) };
  }
  const effectiveFps = clipFps > 0 ? clipFps : action?.fps ?? 30;
  const rawFrame = Math.floor(clampedLocal * effectiveFps * spd + 1e-6);
  const frameIndex = loop ? ((rawFrame % count) + count) % count : clamp(rawFrame, 0, count - 1);
  return { cellIndex: frameIndex, frameIndex, cellDurationS: 1 / effectiveFps };
}

/** Lerp two points */
function lerpPt(a: Point2D, b: Point2D, u: number): Point2D {
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
  };
}

/** Get raw guide point entry (manual overrides auto; never mutates auto) */
export function getMergedGuideEntry(
  manual: GuidePointsMap,
  auto: GuidePointsMap,
  assetId: string,
  actionName: string,
  frameIndex: number
): { entry: GuideFramePoints | undefined; source: 'manual' | 'auto' | 'none' } {
  const key = String(frameIndex);
  const manualEntry = manual?.[assetId]?.[actionName]?.[key];
  if (manualEntry && (manualEntry.foot?.length || manualEntry.weapon || manualEntry.y_fix !== undefined)) {
    return { entry: manualEntry, source: 'manual' };
  }
  const autoEntry = auto?.[assetId]?.[actionName]?.[key];
  if (autoEntry) {
    return { entry: autoEntry, source: 'auto' };
  }
  return { entry: undefined, source: 'none' };
}

/** Resolve non-disappearing foot & weapon points using manual > auto > neighbor interpolation > anchor fallback */
function resolveGuideForFrame(
  manual: GuidePointsMap,
  auto: GuidePointsMap,
  assetId: string,
  actionName: string,
  frameIndex: number,
  action: ActionDefinition | undefined,
  policy: 'interpolate' | 'last_known' | 'anchor'
): {
  foot: Point2D[];
  weapon: [Point2D, Point2D] | null;
  yFix: number;
  xFix: number;
  status: EvaluatedObjectState['guideStatus'];
  source: EvaluatedObjectState['guideSource'];
  reason?: string;
} {
  const frameCount = action?.frameCount ?? 1;
  const anchor = action?.anchor ?? { x: 160, y: 260 };
  const direct = getMergedGuideEntry(manual, auto, assetId, actionName, frameIndex);

  const yFix =
    (direct.entry?.y_fix ?? 0) +
    (action?.yFix?.[frameIndex] ?? 0);
  const xFix =
    (direct.entry?.x_fix ?? 0) +
    (action?.xFix?.[frameIndex] ?? 0);

  const hasValidFoot = Boolean(direct.entry?.foot && direct.entry.foot.length > 0);
  const hasValidWeapon = Boolean(direct.entry?.weapon && direct.entry.weapon.length === 2);
  const autoQuality = direct.entry?.quality;

  if (direct.source === 'manual' && (hasValidFoot || hasValidWeapon)) {
    return {
      foot: direct.entry?.foot?.length ? direct.entry.foot : [anchor],
      weapon: direct.entry?.weapon ?? null,
      yFix,
      xFix,
      status: 'manual',
      source: 'manual',
    };
  }

  if (direct.source === 'auto' && hasValidFoot && autoQuality !== 'missing' && autoQuality !== 'suspect') {
    return {
      foot: direct.entry!.foot!,
      weapon: direct.entry?.weapon ?? null,
      yFix,
      xFix,
      status: 'ok',
      source: 'auto',
    };
  }

  // Foot or weapon missing/suspect — NEVER let lines silently disappear!
  const reason =
    direct.entry?.reason ||
    (autoQuality === 'missing'
      ? '该帧自动测量缺失（可能因武器遮挡或大弧挥砍），请手工补点'
      : autoQuality === 'suspect'
      ? '该帧自动脚点可疑（可能受到剑尖/披风干扰），建议人工核对'
      : '未找到该帧自动锚点，当前显示邻近帧插值/占位锚点');

  // Search nearest valid neighbors for foot & weapon
  const findNearest = (
    predicate: (g: GuideFramePoints) => boolean
  ): {
    prev?: { idx: number; g: GuideFramePoints };
    next?: { idx: number; g: GuideFramePoints };
  } => {
    let prev: { idx: number; g: GuideFramePoints } | undefined;
    let next: { idx: number; g: GuideFramePoints } | undefined;
    for (let i = frameIndex - 1; i >= 0; i--) {
      const m = getMergedGuideEntry(manual, auto, assetId, actionName, i);
      if (m.entry && predicate(m.entry) && m.entry.quality !== 'missing') {
        prev = { idx: i, g: m.entry };
        break;
      }
    }
    for (let i = frameIndex + 1; i < frameCount; i++) {
      const m = getMergedGuideEntry(manual, auto, assetId, actionName, i);
      if (m.entry && predicate(m.entry) && m.entry.quality !== 'missing') {
        next = { idx: i, g: m.entry };
        break;
      }
    }
    return { prev, next };
  };

  let foot: Point2D[] = [];
  let weapon: [Point2D, Point2D] | null = hasValidWeapon ? direct.entry!.weapon! : null;
  let source: EvaluatedObjectState['guideSource'] = 'anchor_fallback';

  if (hasValidFoot) {
    foot = direct.entry!.foot!;
    source = 'auto';
  } else if (policy !== 'anchor') {
    const { prev, next } = findNearest((g) => Boolean(g.foot && g.foot.length > 0));
    if (policy === 'last_known' && prev) {
      foot = prev.g.foot!;
      source = 'interpolated';
    } else if (prev && next) {
      const u = (frameIndex - prev.idx) / (next.idx - prev.idx);
      const pf = prev.g.foot!;
      const nf = next.g.foot!;
      foot = pf.map((p, idx) => lerpPt(p, nf[Math.min(idx, nf.length - 1)], u));
      source = 'interpolated';
    } else if (prev) {
      foot = prev.g.foot!;
      source = 'interpolated';
    } else if (next) {
      foot = next.g.foot!;
      source = 'interpolated';
    }
  }

  if (foot.length === 0) {
    foot = [{ x: anchor.x, y: anchor.y }];
    source = 'anchor_fallback';
  }

  if (!weapon && policy !== 'anchor') {
    const { prev, next } = findNearest((g) => Boolean(g.weapon && g.weapon.length === 2));
    if (policy === 'last_known' && prev?.g.weapon) {
      weapon = prev.g.weapon;
    } else if (prev?.g.weapon && next?.g.weapon) {
      const u = (frameIndex - prev.idx) / (next.idx - prev.idx);
      weapon = [
        lerpPt(prev.g.weapon[0], next.g.weapon[0], u),
        lerpPt(prev.g.weapon[1], next.g.weapon[1], u),
      ];
    } else if (prev?.g.weapon) {
      weapon = prev.g.weapon;
    } else if (next?.g.weapon) {
      weapon = next.g.weapon;
    }
  }

  const status: EvaluatedObjectState['guideStatus'] =
    autoQuality === 'missing' || !hasValidFoot
      ? 'missing'
      : autoQuality === 'suspect'
      ? 'suspect'
      : 'fallback';

  return {
    foot,
    weapon,
    yFix,
    xFix,
    status,
    source,
    reason,
  };
}

/** Deterministic pseudo-random shake offset from time */
function computeShakeOffset(events: TimelineEvent[], t: number): Point2D {
  let sx = 0;
  let sy = 0;
  for (const ev of events) {
    if (ev.type !== 'camera_shake') continue;
    const dur = ev.duration ?? 0.18;
    if (t >= ev.t && t < ev.t + dur) {
      const decay = 1 - (t - ev.t) / dur;
      const amp = (ev.intensity ?? 8) * decay;
      sx += Math.sin(t * 173.3) * amp;
      sy += Math.cos(t * 211.7) * amp * 0.7;
    }
  }
  return { x: sx, y: sy };
}

/**
 * Pure time evaluation function applyTime(project, t) — mirrors Godot battle_flow.gd.
 * Returns complete, deterministic frame state for rendering, scrubbing, contact sheets, and video export.
 */
export function applyTime(project: WorkshopProject, rawTime: number): EvaluatedStageFrame {
  const fps = Math.max(1, project.stage.fps || 30);
  const duration = Math.max(0.1, project.stage.duration || 10.5);
  const time = clamp(rawTime, 0, duration);
  const totalFrames = Math.round(duration * fps);
  const outputFrame = clamp(Math.floor(time * fps + 1e-6), 0, Math.max(0, totalFrames - 1));

  const { effectiveTime, inHitstop } = computeEffectiveTime(time, project.events);
  const cameraShake = computeShakeOffset(project.events, time);

  const activeEvents = project.events.filter((ev) => {
    const dur = ev.duration ?? 0.12;
    return time >= ev.t - 1e-6 && time <= ev.t + Math.max(0.05, dur);
  });

  const warnings: EvaluatedStageFrame['warnings'] = [];
  const objById = new Map<string, EvaluatedObjectState>();

  const evaluatedObjects: EvaluatedObjectState[] = project.objects.map((obj) => {
    const track = project.tracks[obj.id];
    const visible = evaluateStepBool(track?.visible, (k) => k.visible, obj.visible, effectiveTime);
    const flip = evaluateStepBool(track?.flip, (k) => k.flip, obj.flip, effectiveTime);
    const z = evaluateStepNumber(track?.z, (k) => k.z, obj.z, effectiveTime);
    const pos = evaluatePositionTrack(track, obj.initialPos, effectiveTime);

    const clip = findActiveClip(project.clips, obj.id, effectiveTime);
    const asset = project.assets[obj.asset];
    const action = clip ? asset?.actions[clip.action] : undefined;

    const clipAction =
      clip && action && clip.cells && clip.cells.length > 0
        ? { ...action, cells: clip.cells }
        : action;
    const clipFrameMode =
      clip && clip.cells && clip.cells.length > 0 ? 'cell_durations' : clip?.frame_mode ?? 'source_fps';

    const activeCell = clip
      ? evaluateActiveCell(
          effectiveTime - clip.t0,
          clip.t1 - clip.t0,
          clipAction,
          clip.fps,
          clip.speed,
          clip.loop,
          clipFrameMode,
          clip.holdLastFrame
        )
      : { cellIndex: 0, frameIndex: 0, cellDurationS: 1 / fps };
    const sourceFrame = activeCell.frameIndex;

    const cellWidth = action?.cellWidth ?? 320;
    const cellHeight = action?.cellHeight ?? 320;
    const anchor = action?.anchor ?? { x: cellWidth / 2, y: Math.round(cellHeight * 0.8125) };

    const guide = clip
      ? resolveGuideForFrame(
          project.guides.manual,
          project.guides.auto,
          obj.asset,
          clip.action,
          sourceFrame,
          action,
          project.guides.config.fallbackPolicy
        )
      : {
          foot: [anchor],
          weapon: null,
          yFix: 0,
          xFix: 0,
          status: 'missing' as const,
          source: 'none' as const,
          reason: '当前对象无动作片段',
        };

    const footStagePoints = guide.foot.map((p) =>
      cellPointToStage(p, anchor, pos, flip, obj.scale, guide.xFix, guide.yFix)
    );
    const weaponStageLine: [Point2D, Point2D] | null = guide.weapon
      ? [
          cellPointToStage(guide.weapon[0], anchor, pos, flip, obj.scale, guide.xFix, guide.yFix),
          cellPointToStage(guide.weapon[1], anchor, pos, flip, obj.scale, guide.xFix, guide.yFix),
        ]
      : null;

    // Flash / hurt intensity
    let flashAmount = 0;
    for (const ev of project.events) {
      if ((ev.type === 'flash' || ev.type === 'hurt') && ev.target === obj.id) {
        const dur = ev.duration ?? 0.14;
        if (time >= ev.t && time < ev.t + dur) {
          const decay = 1 - (time - ev.t) / dur;
          flashAmount = Math.max(flashAmount, (ev.intensity ?? 0.85) * decay);
        }
      }
    }

    const frameMeta = action?.frames[sourceFrame];
    const isEmptyFrame = Boolean(frameMeta?.empty);

    if (visible && clip && (guide.status === 'missing' || guide.status === 'suspect' || guide.status === 'fallback')) {
      warnings.push({
        objectId: obj.id,
        objectName: obj.name,
        assetId: obj.asset,
        actionName: clip.action,
        sourceFrame,
        status: guide.status,
        reason: guide.reason ?? '需人工检查锚点',
      });
    }

    const state: EvaluatedObjectState = {
      id: obj.id,
      name: obj.name,
      kind: obj.kind,
      assetId: obj.asset,
      actionName: clip?.action ?? null,
      clipId: clip?.id ?? null,
      visible,
      x: pos.x + guide.xFix,
      y: pos.y + guide.yFix,
      flip,
      flipY: Boolean(obj.flipY),
      rotationDeg: obj.rotationDeg ?? 0,
      scale: obj.scale,
      z,
      sourceFrame,
      sourceCellIndex: activeCell.cellIndex,
      cellDurationS: activeCell.cellDurationS,
      sourceFps: clip?.fps ?? action?.fps ?? 30,
      frameCount: action?.frameCount ?? 1,
      cellWidth,
      cellHeight,
      anchor,
      flashAmount,
      footStagePoints,
      weaponStageLine,
      guideStatus: guide.status,
      guideSource: guide.source,
      guideReason: guide.reason,
      yFix: guide.yFix,
      xFix: guide.xFix,
      isEmptyFrame,
    };
    objById.set(obj.id, state);
    return state;
  });

  // Evaluate independent FX / Projectile / Hit items
  const evaluatedFx: EvaluatedFxState[] = project.fx.map((item) => {
    const active = time >= item.t0 - 1e-6 && time <= item.t1 + 1e-6;
    const span = Math.max(0.01, item.t1 - item.t0);
    const progress = clamp((time - item.t0) / span, 0, 1);

    const asset = project.assets[item.asset];
    const action = asset?.actions[item.action];
    const sourceFrame = active
      ? computeSourceFrame(
          time - item.t0,
          span,
          action,
          item.fps,
          item.speed,
          item.loop,
          action?.cells?.length ? 'cell_durations' : 'source_fps',
          false
        )
      : 0;

    let x = item.position.x;
    let y = item.position.y;
    const ox = item.offset?.x ?? 0;
    const oy = item.offset?.y ?? 0;

    if (item.space === 'projectile' && item.trajectory) {
      const pt = sampleParabola(item.trajectory, progress);
      x = pt.x;
      y = pt.y;
    } else if (item.space === 'world') {
      x = item.position.x;
      y = item.position.y;
    } else if (
      item.space === 'caster' ||
      item.space === 'object' ||
      item.space === 'target' ||
      item.space === 'hit_point'
    ) {
      const refId =
        item.space === 'caster'
          ? item.followObject ?? project.skill?.casterObjectId ?? 'hero'
          : item.space === 'target'
          ? item.targetObject ?? item.followObject
          : item.followObject ?? item.targetObject;
      if (refId) {
        if (item.detachOnSpawn) {
          // Freeze world position at spawn time t0 so FX never gets dragged back with a retreating character!
          const refObjDef = project.objects.find((o) => o.id === refId);
          const refTrack = project.tracks[refId];
          const spawnEff = computeEffectiveTime(item.t0, project.events).effectiveTime;
          const spawnPos = evaluatePositionTrack(refTrack, refObjDef?.initialPos ?? item.position, spawnEff);
          x = spawnPos.x + ox;
          y = spawnPos.y + oy;
        } else {
          const refState = objById.get(refId);
          if (refState) {
            x = refState.x + ox;
            y = refState.y + oy;
          }
        }
      }
    }

    return {
      id: item.id,
      name: item.name,
      kind: item.kind,
      assetId: item.asset,
      actionName: item.action,
      space: item.space,
      visible: active,
      x,
      y,
      flip: item.flip,
      scale: item.scale,
      z: item.z,
      opacity: item.opacity ?? 1,
      sourceFrame,
      sourceFps: item.fps || action?.fps || 30,
      frameCount: action?.frameCount ?? 1,
      progress,
      trajectory: item.trajectory,
    };
  });

  return {
    time,
    effectiveTime,
    outputFrame,
    totalFrames,
    inHitstop,
    cameraShake,
    activeEvents,
    objects: evaluatedObjects,
    fx: evaluatedFx,
    warnings,
  };
}

/**
 * Scan the entire timeline for all missing/suspect/fallback anchor frames across all objects.
 * Returns a deduplicated list sorted by first occurrence time for quick jumping.
 */
export function scanAnchorIssues(project: WorkshopProject): Array<{
  key: string;
  objectId: string;
  objectName: string;
  assetId: string;
  actionName: string;
  sourceFrame: number;
  firstTime: number;
  status: 'missing' | 'suspect' | 'fallback';
  reason: string;
}> {
  const seen = new Set<string>();
  const issues: Array<{
    key: string;
    objectId: string;
    objectName: string;
    assetId: string;
    actionName: string;
    sourceFrame: number;
    firstTime: number;
    status: 'missing' | 'suspect' | 'fallback';
    reason: string;
  }> = [];

  const fps = Math.max(1, project.stage.fps || 30);
  const totalFrames = Math.round(project.stage.duration * fps);
  for (let f = 0; f < totalFrames; f++) {
    const t = f / fps;
    const frame = applyTime(project, t);
    for (const w of frame.warnings) {
      const key = `${w.assetId}::${w.actionName}::${w.sourceFrame}`;
      if (!seen.has(key)) {
        seen.add(key);
        issues.push({
          key,
          objectId: w.objectId,
          objectName: w.objectName,
          assetId: w.assetId,
          actionName: w.actionName,
          sourceFrame: w.sourceFrame,
          firstTime: round4(t),
          status: w.status,
          reason: w.reason,
        });
      }
    }
  }
  return issues;
}
