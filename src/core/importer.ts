import type {
  ActionDefinition,
  AssetDefinition,
  FrameRect,
  GuidePointsMap,
  Point2D,
  WorkshopProject,
} from '../types/project';

/**
 * Parse various SS6 / SpriteStudio6 extracted JSON layouts or simple grid atlas JSONs
 * into normalized ActionDefinition entries.
 */
export function parseAssetAtlasJson(
  rawJson: unknown,
  fallbackId: string,
  atlasWidth = 1280,
  atlasHeight = 320
): {
  actions: Record<string, ActionDefinition>;
  autoGuides: GuidePointsMap;
  warnings: string[];
} {
  const warnings: string[] = [];
  const actions: Record<string, ActionDefinition> = {};
  const autoGuides: GuidePointsMap = {};

  if (!rawJson || typeof rawJson !== 'object') {
    warnings.push('JSON 内容无效，已按单帧默认网格解析');
    actions['default'] = buildGridAction('default', 1, 30, 320, 320, atlasWidth);
    return { actions, autoGuides, warnings };
  }

  const obj = rawJson as Record<string, unknown>;
  const rootActions = (obj.actions || obj.animations || obj.anims) as Record<string, unknown> | undefined;
  const globalCellW = num(obj.cellWidth ?? obj.frameWidth ?? obj.cell_w ?? obj.width, 320);
  const globalCellH = num(obj.cellHeight ?? obj.frameHeight ?? obj.cell_h ?? obj.height, 320);
  const globalFps = num(obj.fps, 30);

  if (rootActions && typeof rootActions === 'object' && !Array.isArray(rootActions)) {
    for (const [actionName, rawAct] of Object.entries(rootActions)) {
      if (!rawAct || typeof rawAct !== 'object') continue;
      const act = rawAct as Record<string, unknown>;
      const cellW = num(act.cellWidth ?? act.frameWidth ?? act.cell_w ?? (act.canvas as number[] | undefined)?.[0], globalCellW);
      const cellH = num(act.cellHeight ?? act.frameHeight ?? act.cell_h ?? (act.canvas as number[] | undefined)?.[1], globalCellH);
      const fps = num(act.fps, globalFps);
      const rawFrames = Array.isArray(act.frames) ? act.frames : [];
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
          frames.push({
            x: num(rf.x, (i % cols) * cellW),
            y: num(rf.y, Math.floor(i / cols) * cellH),
            w: num(rf.w ?? rf.width, cellW),
            h: num(rf.h ?? rf.height, cellH),
            ox: num(rf.ox, 0),
            oy: num(rf.oy, 0),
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
          });
        }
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
        defaultLoop: Boolean(act.loop),
        status: 'ok',
      };
    }
  } else if (Array.isArray(obj.frames)) {
    // Flat frame list JSON
    const rawFrames = obj.frames as Record<string, unknown>[];
    const frameCount = Math.max(1, rawFrames.length);
    const cols = Math.max(1, Math.floor(atlasWidth / globalCellW));
    const actionName = typeof obj.action === 'string' ? obj.action : 'default';
    actions[actionName] = {
      name: actionName,
      label: actionName,
      fps: globalFps,
      frameCount,
      cellWidth: globalCellW,
      cellHeight: globalCellH,
      anchor: parsePoint(obj.anchor ?? obj.pivot, {
        x: Math.round(globalCellW / 2),
        y: Math.round(globalCellH * 0.8125),
      }),
      frames: rawFrames.map((rf, i) => ({
        x: num(rf.x, (i % cols) * globalCellW),
        y: num(rf.y, Math.floor(i / cols) * globalCellH),
        w: num(rf.w ?? rf.width, globalCellW),
        h: num(rf.h ?? rf.height, globalCellH),
        empty: Boolean(rf.empty),
      })),
      status: 'ok',
    };
  } else {
    warnings.push('未识别到 actions/animations/frames 字段，已按图集宽高估算帧数');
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
  }

  // Flag frames with no auto guide data so producer sees yellow warnings
  for (const [actName, actDef] of Object.entries(actions)) {
    if (!autoGuides[fallbackId]?.[actName]) {
      warnings.push(`动作「${actName}」(${actDef.frameCount}帧) 未包含自动锚点，已标记为需人工检查`);
    }
  }

  return { actions, autoGuides, warnings };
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

/** Build a clean AssetDefinition from loose frame sequence URLs */
export function createSequenceAsset(
  id: string,
  name: string,
  category: AssetDefinition['category'],
  actionName: string,
  fps: number,
  cellWidth: number,
  cellHeight: number,
  frameDataUrls: string[],
  anchor?: Point2D
): AssetDefinition {
  const safeAnchor = anchor ?? {
    x: Math.round(cellWidth / 2),
    y: Math.round(cellHeight * 0.8125),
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
        frames: frameDataUrls.map(() => ({ x: 0, y: 0, w: cellWidth, h: cellHeight })),
        frameDataUrls,
        defaultLoop: category === 'fx',
        status: 'ok',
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
  return {
    project: {
      version: 1,
      name: obj.name || '未命名演出工程',
      updatedAt: obj.updatedAt || new Date().toISOString(),
      stage: {
        width: obj.stage.width || 1280,
        height: obj.stage.height || 720,
        fps: obj.stage.fps || 30,
        ground_y: obj.stage.ground_y ?? 452,
        center_x: obj.stage.center_x ?? 640,
        duration: obj.stage.duration || 10.5,
        background: obj.stage.background || 'assets/bg.png',
        backgroundDataUrl: obj.stage.backgroundDataUrl,
        backgroundColor: obj.stage.backgroundColor || '#131822',
      },
      assets: obj.assets,
      objects: obj.objects,
      clips: obj.clips,
      tracks: obj.tracks || {},
      fx: obj.fx || [],
      events: obj.events || [],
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
  const frames: FrameRect[] = [];
  for (let i = 0; i < frameCount; i++) {
    frames.push({
      x: (i % cols) * cellW,
      y: Math.floor(i / cols) * cellH,
      w: cellW,
      h: cellH,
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
    status: 'ok',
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
