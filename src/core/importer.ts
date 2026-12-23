import type {
  ActionCell,
  ActionDefinition,
  AssetDefinition,
  FrameRect,
  GuidePointsMap,
  Point2D,
  WorkshopProject,
} from '../types/project';
import { fpsToCellDurationS, normalizeActionCells, roundSec } from './timeModel';

export type DurationUnitOption = 'auto' | 'ms' | 'seconds' | 'fps_fallback';

/**
 * Parse SS6 / SpriteStudio6 extracted JSON, Pixelorama JSON, or grid atlas JSONs
 * into normalized ActionDefinition entries with authoritative per-cell duration_s.
 */
export function parseAssetAtlasJson(
  rawJson: unknown,
  fallbackId: string,
  atlasWidth = 1280,
  atlasHeight = 320,
  durationUnit: DurationUnitOption = 'auto'
): {
  actions: Record<string, ActionDefinition>;
  autoGuides: GuidePointsMap;
  warnings: string[];
  detectedUnit?: 'ms' | 'seconds' | 'fps_fallback' | 'legacy_fps';
} {
  const warnings: string[] = [];
  const actions: Record<string, ActionDefinition> = {};
  const autoGuides: GuidePointsMap = {};
  let detectedUnit: 'ms' | 'seconds' | 'fps_fallback' | 'legacy_fps' = 'legacy_fps';

  if (!rawJson || typeof rawJson !== 'object') {
    warnings.push('JSON 内容无效，已按单帧默认网格解析');
    actions['default'] = buildGridAction('default', 1, 30, 320, 320, atlasWidth);
    return { actions, autoGuides, warnings, detectedUnit: 'fps_fallback' };
  }

  const obj = rawJson as Record<string, unknown>;
  const rootActions = (obj.actions || obj.animations || obj.anims) as Record<string, unknown> | undefined;
  const globalCellW = num(obj.cellWidth ?? obj.frameWidth ?? obj.cell_w ?? obj.width, 320);
  const globalCellH = num(obj.cellHeight ?? obj.frameHeight ?? obj.cell_h ?? obj.height, 320);
  const globalFps = num(obj.fps, 30);
  const meta = (obj.meta && typeof obj.meta === 'object' ? obj.meta : {}) as Record<string, unknown>;
  const isPixelorama =
    typeof meta.app === 'string' && meta.app.toLowerCase().includes('pixelorama');

  let ambiguousSmallCount = 0;
  let ambiguousSample: number | null = null;

  const resolveRawDuration = (rawDur: unknown, fallbackFps: number): { s: number; unit: 'ms' | 'seconds' | 'fps_fallback' } => {
    const defS = fpsToCellDurationS(fallbackFps);
    if (durationUnit === 'fps_fallback' || typeof rawDur !== 'number' || !Number.isFinite(rawDur) || rawDur <= 0) {
      return { s: defS, unit: 'fps_fallback' };
    }
    if (durationUnit === 'ms') return { s: roundSec(rawDur / 1000), unit: 'ms' };
    if (durationUnit === 'seconds') return { s: roundSec(rawDur), unit: 'seconds' };
    // Auto mode: Pixelorama/Aseprite JSON exports duration in milliseconds (typically >= 10, integer)
    if (isPixelorama || rawDur >= 10) {
      return { s: roundSec(rawDur / 1000), unit: 'ms' };
    }
    // Ambiguous small float/number (< 10): aggregate instead of repeating once per frame!
    ambiguousSmallCount++;
    if (ambiguousSample === null) ambiguousSample = rawDur;
    return { s: roundSec(rawDur), unit: 'seconds' };
  };

  if (rootActions && typeof rootActions === 'object' && !Array.isArray(rootActions)) {
    for (const [actionName, rawAct] of Object.entries(rootActions)) {
      if (!rawAct || typeof rawAct !== 'object') continue;
      const act = rawAct as Record<string, unknown>;
      const cellW = num(act.cellWidth ?? act.frameWidth ?? act.cell_w ?? (act.canvas as number[] | undefined)?.[0], globalCellW);
      const cellH = num(act.cellHeight ?? act.frameHeight ?? act.cell_h ?? (act.canvas as number[] | undefined)?.[1], globalCellH);
      const fps = num(act.fps, globalFps);
      const rawFrames = Array.isArray(act.frames) ? act.frames : [];
      const rawCells = Array.isArray(act.cells) ? act.cells : [];
      const frameCount = Math.max(1, num(act.frameCount ?? act.frame_count ?? rawFrames.length, 1));
      const anchor = parsePoint(act.anchor ?? act.pivot ?? obj.anchor ?? obj.pivot, {
        x: Math.round(cellW / 2),
        y: Math.round(cellH * 0.8125),
      });

      const frames: FrameRect[] = [];
      const cols = Math.max(1, Math.floor(atlasWidth / cellW));

      for (let i = 0; i < frameCount; i++) {
        const rf = rawFrames[i] as Record<string, unknown> | undefined;
        if (rf && typeof rf === 'object') {
          const rawDur = rf.duration_s ?? rf.duration;
          const durResolved =
            typeof rf.duration_s === 'number'
              ? { s: roundSec(rf.duration_s), unit: 'seconds' as const }
              : resolveRawDuration(rawDur, fps);
          detectedUnit = durResolved.unit;
          frames.push({
            x: num(rf.x, (i % cols) * cellW),
            y: num(rf.y, Math.floor(i / cols) * cellH),
            w: num(rf.w ?? rf.width, cellW),
            h: num(rf.h ?? rf.height, cellH),
            ox: num(rf.ox, 0),
            oy: num(rf.oy, 0),
            duration_s: durResolved.s,
            empty: Boolean(rf.empty),
            note: typeof rf.note === 'string' ? rf.note : undefined,
          });
          // Extract embedded foot/weapon points if present
          const footRaw = rf.foot ?? rf.boots;
          const weaponRaw = rf.weapon ?? rf.weapon_line;
          if (footRaw || weaponRaw) {
            autoGuides[fallbackId] = autoGuides[fallbackId] || {};
            autoGuides[fallbackId][actionName] = autoGuides[fallbackId][actionName] || {};
            autoGuides[fallbackId][actionName][String(i)] = {
              foot: parsePointList(footRaw),
              weapon: parseLine(weaponRaw),
              quality: 'ok',
            };
          }
        } else {
          frames.push({
            x: (i % cols) * cellW,
            y: Math.floor(i / cols) * cellH,
            w: cellW,
            h: cellH,
            duration_s: fpsToCellDurationS(fps),
          });
        }
      }

      // Preserve explicit cells array when provided (Requirement A)
      let cells: ActionCell[];
      if (rawCells.length > 0) {
        cells = rawCells.map((rc, idx) => {
          const c = (rc && typeof rc === 'object' ? rc : {}) as Record<string, unknown>;
          return {
            id: typeof c.id === 'string' ? c.id : `cell_${idx}`,
            frame: Math.max(0, Math.min(frameCount - 1, num(c.frame, idx))),
            duration_s: roundSec(num(c.duration_s, fpsToCellDurationS(fps))),
          };
        });
        detectedUnit = 'seconds';
      } else {
        cells = frames.map((f, i) => ({
          id: `cell_${i}`,
          frame: i,
          duration_s: roundSec(f.duration_s ?? fpsToCellDurationS(fps)),
        }));
      }

      actions[actionName] = {
        name: actionName,
        label: typeof act.label === 'string' ? act.label : actionName,
        fps,
        frameCount,
        cellWidth: cellW,
        cellHeight: cellH,
        anchor,
        frames,
        cells,
        defaultLoop: Boolean(act.loop),
        status: 'ok',
        importedDurationUnit: detectedUnit,
      };
    }
  } else if (Array.isArray(obj.frames)) {
    // Flat frame list JSON (including Pixelorama / Aseprite array exports!)
    const rawFrames = obj.frames as Record<string, unknown>[];
    const frameCount = Math.max(1, rawFrames.length);
    const firstFrameObj = rawFrames[0]?.frame as Record<string, unknown> | undefined;
    const cellW = num(firstFrameObj?.w ?? obj.cellWidth ?? obj.frameWidth, globalCellW);
    const cellH = num(firstFrameObj?.h ?? obj.cellHeight ?? obj.frameHeight, globalCellH);
    const cols = Math.max(1, Math.floor(atlasWidth / Math.max(1, cellW)));
    const actionName = typeof obj.action === 'string' ? obj.action : 'default';

    const frames: FrameRect[] = [];
    const cells: ActionCell[] = [];
    rawFrames.forEach((rf, i) => {
      const sub = (rf.frame && typeof rf.frame === 'object' ? rf.frame : rf) as Record<string, unknown>;
      const rawDur = rf.duration_s ?? rf.duration;
      const durResolved =
        typeof rf.duration_s === 'number'
          ? { s: roundSec(rf.duration_s), unit: 'seconds' as const }
          : resolveRawDuration(rawDur, globalFps);
      detectedUnit = durResolved.unit;
      frames.push({
        x: num(sub.x, (i % cols) * cellW),
        y: num(sub.y, Math.floor(i / cols) * cellH),
        w: num(sub.w ?? sub.width, cellW),
        h: num(sub.h ?? sub.height, cellH),
        duration_s: durResolved.s,
        empty: Boolean(rf.empty),
      });
      cells.push({
        id: `cell_${i}`,
        frame: i,
        duration_s: durResolved.s,
      });
    });

    if (isPixelorama) {
      const unitDesc: Record<string, string> = {
        ms: '毫秒',
        seconds: '秒',
        fps_fallback: '默认帧率',
        legacy_fps: '默认帧率',
      };
      warnings.push(`已识别 Pixelorama 格式，按「${unitDesc[detectedUnit] ?? '默认帧率'}」读取时长`);
    }

    actions[actionName] = {
      name: actionName,
      label: actionName,
      fps: globalFps,
      frameCount,
      cellWidth: cellW,
      cellHeight: cellH,
      anchor: parsePoint(obj.anchor ?? obj.pivot, {
        x: Math.round(cellW / 2),
        y: Math.round(cellH * 0.8125),
      }),
      frames,
      cells,
      status: 'ok',
      importedDurationUnit: detectedUnit,
    };
  } else {
    warnings.push('未识别帧表，已按图集尺寸切分并按默认帧率初始化');
    const cols = Math.max(1, Math.floor(atlasWidth / globalCellW));
    const rows = Math.max(1, Math.floor(atlasHeight / globalCellH));
    actions['default'] = buildGridAction(
      'default',
      cols * rows,
      globalFps,
      globalCellW,
      globalCellH,
      atlasWidth
    );
    detectedUnit = 'fps_fallback';
  }

  // Emit ONE deduplicated warning for ambiguous small duration values across all frames
  if (ambiguousSmallCount > 0) {
    warnings.unshift(
      `${ambiguousSmallCount} 帧时长数值较小（如 ${ambiguousSample}），已按秒处理；如需切换请改为「毫秒」或「按默认帧率」`
    );
  }

  // Summarize actions lacking auto anchor data in a single concise line
  const missingAnchorActions = Object.keys(actions).filter((actName) => !autoGuides[fallbackId]?.[actName]);
  if (missingAnchorActions.length > 0) {
    const label =
      missingAnchorActions.length === 1
        ? `动作「${missingAnchorActions[0]}」无锚点数据，按默认脚底对齐`
        : `${missingAnchorActions.length} 个动作无锚点数据，按默认脚底对齐`;
    warnings.push(label);
  }

  return { actions, autoGuides, warnings, detectedUnit };
}

/** Merge imported guide_points.json into normalized GuidePointsMap */
export function parseGuidePointsJson(raw: unknown): GuidePointsMap {
  if (!raw || typeof raw !== 'object') return {};
  const result: GuidePointsMap = {};
  const root = raw as Record<string, unknown>;

  for (const [assetId, actions] of Object.entries(root)) {
    if (!actions || typeof actions !== 'object') continue;
    result[assetId] = {};
    for (const [actionName, frames] of Object.entries(actions as Record<string, unknown>)) {
      if (!frames || typeof frames !== 'object') continue;
      result[assetId][actionName] = {};
      for (const [frameKey, val] of Object.entries(frames as Record<string, unknown>)) {
        if (!val || typeof val !== 'object') continue;
        const g = val as Record<string, unknown>;
        const foot = parsePointList(g.foot ?? g.boots ?? g.feet);
        const weapon = parseLine(g.weapon ?? g.weapon_line);
        const quality: 'ok' | 'suspect' | 'missing' =
          g.quality === 'missing' || g.quality === 'suspect' || g.quality === 'ok'
            ? g.quality
            : foot && foot.length > 0
            ? 'ok'
            : 'missing';
        result[assetId][actionName][frameKey] = {
          foot,
          weapon,
          y_fix: typeof g.y_fix === 'number' ? g.y_fix : undefined,
          x_fix: typeof g.x_fix === 'number' ? g.x_fix : undefined,
          quality,
          reason: typeof g.reason === 'string' ? g.reason : undefined,
        };
      }
    }
  }
  return result;
}

/** Build a clean AssetDefinition from loose frame sequence URLs with per-cell default 1/FPS duration_s */
export function createSequenceAsset(
  id: string,
  name: string,
  category: AssetDefinition['category'],
  actionName: string,
  fps: number,
  cellWidth: number,
  cellHeight: number,
  frameDataUrls: string[],
  anchor?: Point2D,
  cellDurationsS?: number[],
  importedDurationUnit: ActionDefinition['importedDurationUnit'] = 'fps_fallback'
): AssetDefinition {
  const safeAnchor = anchor ?? {
    x: Math.round(cellWidth / 2),
    y: Math.round(cellHeight * 0.8125),
  };
  const defaultDur = fpsToCellDurationS(fps);
  const getDur = (i: number) => {
    const d = cellDurationsS?.[i];
    return typeof d === 'number' && Number.isFinite(d) && d > 0 ? roundSec(d) : defaultDur;
  };
  return {
    id,
    name,
    category,
    sourceType: 'imported',
    sourceLabel: '本地序列帧导入',
    atlasPath: `assets/${id}/${actionName}_seq`,
    jsonPath: `assets/${id}/${actionName}.json`,
    actions: {
      [actionName]: {
        name: actionName,
        label: actionName,
        fps,
        frameCount: frameDataUrls.length,
        cellWidth,
        cellHeight,
        anchor: safeAnchor,
        frames: frameDataUrls.map((_, i) => ({
          x: 0,
          y: 0,
          w: cellWidth,
          h: cellHeight,
          duration_s: getDur(i),
        })),
        cells: frameDataUrls.map((_, i) => ({
          id: `cell_${i}`,
          frame: i,
          duration_s: getDur(i),
        })),
        frameDataUrls,
        defaultLoop: category === 'fx',
        status: 'ok',
        importedDurationUnit,
      },
    },
  };
}

/** Validate and migrate an imported workshop project file */
export function validateImportedProject(raw: unknown): {
  project?: WorkshopProject;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { error: '文件不是有效的 JSON 对象' };
  }
  const obj = raw as Partial<WorkshopProject>;
  if (!obj.stage || !obj.objects || !obj.clips || !obj.assets) {
    return { error: '工程文件缺少必要字段（stage / assets / objects / clips）' };
  }
  // Seamlessly migrate legacy assets (only fps + frames) to authoritative cells[].duration_s without losing any frame
  const migratedAssets: WorkshopProject['assets'] = {};
  for (const [id, asset] of Object.entries(obj.assets)) {
    const migratedActions: typeof asset.actions = {};
    for (const [actName, act] of Object.entries(asset.actions || {})) {
      const cells = normalizeActionCells(act);
      migratedActions[actName] = {
        ...act,
        cells,
        importedDurationUnit: act.importedDurationUnit ?? (act.cells?.length ? 'seconds' : 'legacy_fps'),
      };
    }
    migratedAssets[id] = {
      ...asset,
      actions: migratedActions,
    };
  }

  return {
    project: {
      version: 1,
      name: obj.name || '未命名演出工程',
      updatedAt: obj.updatedAt || new Date().toISOString(),
      stage: {
        width: obj.stage.width || 1280,
        height: obj.stage.height || 720,
        fps: obj.stage.fps || 30,
        ground_y: obj.stage.ground_y ?? 620,
        ground_y_2: obj.stage.ground_y_2 ?? 500,
        center_x: obj.stage.center_x ?? 640,
        duration: obj.stage.duration || 10.5,
        background: obj.stage.background || 'assets/bg.png',
        backgroundDataUrl: obj.stage.backgroundDataUrl,
        backgroundColor: obj.stage.backgroundColor || '#131822',
      },
      assets: migratedAssets,
      objects: obj.objects,
      clips: obj.clips,
      tracks: obj.tracks || {},
      fx: obj.fx || [],
      events: obj.events || [],
      skill: obj.skill,
      animEditor: obj.animEditor,
      guides: {
        auto: obj.guides?.auto || {},
        manual: obj.guides?.manual || {},
        config: {
          autoPath: obj.guides?.config?.autoPath || 'guide_points.json',
          show_in_clean: Boolean(obj.guides?.config?.show_in_clean),
          showGround: obj.guides?.config?.showGround ?? true,
          showCenterLine: obj.guides?.config?.showCenterLine ?? true,
          showRuler: obj.guides?.config?.showRuler ?? true,
          showFootPoints: obj.guides?.config?.showFootPoints ?? true,
          showWeaponLine: obj.guides?.config?.showWeaponLine ?? true,
          showParabola: obj.guides?.config?.showParabola ?? true,
          showLabels: obj.guides?.config?.showLabels ?? true,
          showRangeLine: obj.guides?.config?.showRangeLine ?? true,
          linesHiddenOnly: Boolean(obj.guides?.config?.linesHiddenOnly),
          footColor: obj.guides?.config?.footColor || '#22d3ee',
          weaponColor: obj.guides?.config?.weaponColor || '#e879f9',
          groundColor: obj.guides?.config?.groundColor || '#64748b',
          parabolaColor: obj.guides?.config?.parabolaColor || '#fbbf24',
          lineWidth: obj.guides?.config?.lineWidth || 2,
          rulerSteps: obj.guides?.config?.rulerSteps || [40, 80, 120, 160, 200],
          rangeMarkers: obj.guides?.config?.rangeMarkers || [
            { label: '攻击点', x: 452 },
            { label: '中心', x: 640 },
          ],
          fallbackPolicy: obj.guides?.config?.fallbackPolicy || 'interpolate',
        },
      },
    },
  };
}

function buildGridAction(
  name: string,
  frameCount: number,
  fps: number,
  cellW: number,
  cellH: number,
  atlasWidth: number
): ActionDefinition {
  const cols = Math.max(1, Math.floor(atlasWidth / cellW));
  const defaultDur = fpsToCellDurationS(fps);
  const frames: FrameRect[] = [];
  const cells: ActionCell[] = [];
  for (let i = 0; i < frameCount; i++) {
    frames.push({
      x: (i % cols) * cellW,
      y: Math.floor(i / cols) * cellH,
      w: cellW,
      h: cellH,
      duration_s: defaultDur,
    });
    cells.push({
      id: `cell_${i}`,
      frame: i,
      duration_s: defaultDur,
    });
  }
  return {
    name,
    label: name,
    fps,
    frameCount,
    cellWidth: cellW,
    cellHeight: cellH,
    anchor: { x: Math.round(cellW / 2), y: Math.round(cellH * 0.8125) },
    frames,
    cells,
    status: 'ok',
    importedDurationUnit: 'fps_fallback',
  };
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function parsePoint(raw: unknown, fallback: Point2D): Point2D {
  if (Array.isArray(raw) && raw.length >= 2 && typeof raw[0] === 'number' && typeof raw[1] === 'number') {
    return { x: raw[0], y: raw[1] };
  }
  if (raw && typeof raw === 'object') {
    const p = raw as Record<string, unknown>;
    if (typeof p.x === 'number' && typeof p.y === 'number') {
      return { x: p.x, y: p.y };
    }
  }
  return fallback;
}

function parsePointList(raw: unknown): Point2D[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const pts: Point2D[] = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 2 && typeof item[0] === 'number' && typeof item[1] === 'number') {
      pts.push({ x: item[0], y: item[1] });
    } else if (item && typeof item === 'object') {
      const p = item as Record<string, unknown>;
      if (typeof p.x === 'number' && typeof p.y === 'number') {
        pts.push({ x: p.x, y: p.y });
      }
    }
  }
  return pts.length > 0 ? pts : undefined;
}

function parseLine(raw: unknown): [Point2D, Point2D] | undefined {
  const pts = parsePointList(raw);
  if (pts && pts.length >= 2) {
    return [pts[0], pts[1]];
  }
  return undefined;
}
