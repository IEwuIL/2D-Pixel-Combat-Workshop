import type {
  EvaluatedObjectState,
  EvaluatedStageFrame,
  WorkshopProject,
} from '../types/project';
import { formatTimecode, sampleParabola } from './evaluator';

export interface RenderOptions {
  /** Force clean or annotated output (overrides project toggle during video export) */
  forceClean?: boolean;
  forceGuides?: boolean;
  /** Highlight selected object/FX with subtle bounding reticle in editor */
  selectedObjectId?: string | null;
  selectedFxId?: string | null;
  /** Show interactive drag handles for A-H-C / foot / weapon in editor mode */
  interactiveHandles?: boolean;
  /** Show placeholder watermark note at bottom-left */
  showPlaceholderBadge?: boolean;
}

export interface ImageCache {
  atlases: Record<string, HTMLImageElement>;
  frames: Record<string, HTMLImageElement[]>;
  background?: HTMLImageElement;
}

/** Draw subtle atmospheric dungeon stage backdrop when no custom background PNG is imported */
function drawDefaultBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  groundY: number,
  bgColor: string
) {
  if (!bgColor || bgColor === '#000000' || bgColor === '#000') {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
    return;
  }
  const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  skyGrad.addColorStop(0, bgColor || '#0f131b');
  skyGrad.addColorStop(0.65, '#19202e');
  skyGrad.addColorStop(1, '#232a3a');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, groundY);

  // Subtle architectural stone arches silhouette
  ctx.fillStyle = 'rgba(15, 20, 30, 0.45)';
  for (let i = 0; i < 6; i++) {
    const px = i * 240 + 40;
    ctx.fillRect(px, 60, 44, groundY - 60);
    ctx.beginPath();
    ctx.arc(px + 120, 140, 76, Math.PI, 0);
    ctx.lineTo(px + 196, 60);
    ctx.lineTo(px + 44, 60);
    ctx.closePath();
    ctx.fill();
  }

  // Ground plane
  const floorGrad = ctx.createLinearGradient(0, groundY, 0, height);
  floorGrad.addColorStop(0, '#272f3f');
  floorGrad.addColorStop(0.18, '#1d2330');
  floorGrad.addColorStop(1, '#12161e');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, groundY, width, height - groundY);

  // Subtle floor perspective grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let y = groundY + 32; y < height; y += 38) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  for (let x = -160; x <= width + 160; x += 160) {
    ctx.beginPath();
    ctx.moveTo(x, groundY);
    ctx.lineTo(width / 2 + (x - width / 2) * 1.35, height);
    ctx.stroke();
  }
}

export interface ObjectSelectionBox {
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  rotationRad: number;
  handles: {
    top: { x: number; y: number };
    bottom: { x: number; y: number };
    left: { x: number; y: number };
    right: { x: number; y: number };
    rotate: { x: number; y: number };
  };
}

/** Shared geometry helper for dashed selection box, 4 midpoint scale handles, and rotation knob */
export function getObjectSelectionBox(obj: EvaluatedObjectState): ObjectSelectionBox {
  const halfW = Math.max(28, (obj.cellWidth * 0.28) * Math.max(0.1, obj.scale));
  const halfH = Math.max(36, (obj.cellHeight * 0.34) * Math.max(0.1, obj.scale));
  const cx = obj.x;
  const cy = obj.y - halfH;
  const rotRad = ((obj.rotationDeg ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  const toWorld = (lx: number, ly: number) => ({
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos,
  });
  return {
    cx,
    cy,
    halfW,
    halfH,
    rotationRad: rotRad,
    handles: {
      top: toWorld(0, -halfH),
      bottom: toWorld(0, halfH),
      left: toWorld(-halfW, 0),
      right: toWorld(halfW, 0),
      rotate: toWorld(0, -halfH - 26),
    },
  };
}

/**
 * Draw a single sprite frame (either from atlas PNG or loose frame PNG array).
 * If missing/empty, honestly renders a labeled wireframe placeholder box.
 */
function drawSpriteFrame(
  ctx: CanvasRenderingContext2D,
  project: WorkshopProject,
  assetId: string,
  actionName: string | null,
  sourceFrame: number,
  x: number,
  y: number,
  flip: boolean,
  scale: number,
  flashAmount: number,
  cache: ImageCache,
  opacity = 1,
  flipY = false,
  rotationDeg = 0
) {
  const asset = project.assets[assetId];
  // Fallback to default/idle or first available action so newly imported assets never falsely show 缺失素材
  const resolvedActionName =
    actionName && asset?.actions[actionName]
      ? actionName
      : asset?.actions.idle
        ? 'idle'
        : asset
          ? Object.keys(asset.actions)[0] ?? null
          : null;
  const action = resolvedActionName ? asset?.actions[resolvedActionName] : undefined;
  const cellW = action?.cellWidth ?? 320;
  const cellH = action?.cellHeight ?? 320;
  const anchor = action?.anchor ?? { x: cellW / 2, y: Math.round(cellH * 0.8125) };

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate(x, y);

  // Rotate around visual center offset
  if (rotationDeg !== 0) {
    const centerDy = -Math.max(36, cellH * 0.34) * scale;
    ctx.translate(0, centerDy);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    ctx.translate(0, -centerDy);
  }

  ctx.scale(flip ? -scale : scale, flipY ? -scale : scale);

  const safeFrame = Math.max(0, Math.min(Math.max(0, (action?.frameCount ?? 1) - 1), sourceFrame));
  const frameRect = action?.frames[safeFrame];
  const looseImgs = resolvedActionName ? cache.frames[`${assetId}::${resolvedActionName}`] : undefined;
  const looseImg = looseImgs?.[safeFrame] ?? looseImgs?.[0];
  const atlasImg = cache.atlases[assetId];

  let drew = false;
  if (frameRect?.empty) {
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.55)';
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-anchor.x + 80, -anchor.y + 110, 160, 150);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(248, 113, 113, 0.85)';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`空帧 #${safeFrame}`, 0, -anchor.y + 190);
    drew = true;
  } else if (looseImg && looseImg.complete && looseImg.naturalWidth > 0) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(looseImg, -anchor.x, -anchor.y, cellW, cellH);
    drew = true;
  } else if (atlasImg && atlasImg.complete && atlasImg.naturalWidth > 0 && frameRect) {
    ctx.drawImage(
      atlasImg,
      frameRect.x,
      frameRect.y,
      frameRect.w,
      frameRect.h,
      -anchor.x + (frameRect.ox ?? 0),
      -anchor.y + (frameRect.oy ?? 0),
      frameRect.w,
      frameRect.h
    );
    drew = true;
  }

  if (!drew) {
    // Missing asset box — never silently draw nothing or fake pixel art
    ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.fillRect(-60, -140, 120, 140);
    ctx.strokeRect(-60, -140, 120, 140);
    ctx.setLineDash([]);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('缺失素材', 0, -76);
    ctx.font = '11px monospace';
    ctx.fillText(assetId, 0, -54);
  }

  // Hit flash overlay
  if (flashAmount > 0.02) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.65, flashAmount * 0.6)})`;
    ctx.beginPath();
    ctx.ellipse(0, -cellH * 0.28, cellW * 0.22, cellH * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Deterministic 1280×720 stage renderer used identically by:
 * - Live stage preview canvas
 * - Clean MP4/WebM export
 * - Annotated/Guide MP4/WebM export
 * - Contact sheet PNG generator
 */
export function renderStageToCanvas(
  ctx: CanvasRenderingContext2D,
  project: WorkshopProject,
  frame: EvaluatedStageFrame,
  cache: ImageCache,
  options: RenderOptions = {}
) {
  const { width, height, ground_y, center_x } = project.stage;
  const cfg = project.guides.config;
  const showGuides = options.forceGuides
    ? true
    : options.forceClean
    ? false
    : !cfg.linesHiddenOnly;

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Apply camera shake from active events
  if (frame.cameraShake.x !== 0 || frame.cameraShake.y !== 0) {
    ctx.translate(frame.cameraShake.x, frame.cameraShake.y);
  }

  // 1. Background
  if (cache.background && cache.background.complete && cache.background.naturalWidth > 0) {
    ctx.drawImage(cache.background, 0, 0, width, height);
  } else {
    drawDefaultBackdrop(ctx, width, height, ground_y, project.stage.backgroundColor);
  }

  // 2. Under-layer Guides: Height ruler, ground line, center line, range lines
  if (showGuides) {
    ctx.save();
    if (cfg.showRuler) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.font = '11px "JetBrains Mono", monospace';
      for (const step of cfg.rulerSteps || [40, 80, 120, 160, 200]) {
        const y = ground_y - step;
        if (y < 0) continue;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
        ctx.fillText(`-${step}px`, 12, y - 4);
      }
      ctx.setLineDash([]);
    }

    if (cfg.showGround) {
      const gy2 = project.stage.ground_y_2 ?? 500;
      // 后景地线 (默认 500)
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = Math.max(1.2, cfg.lineWidth - 0.5);
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(0, gy2);
      ctx.lineTo(width, gy2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillText(`后排地线 Y2 = ${gy2}（两侧可上4单位）`, 12, gy2 - 6);
      ctx.restore();

      // 前景地线 (默认 620)
      ctx.strokeStyle = cfg.groundColor || '#64748b';
      ctx.lineWidth = Math.max(1.5, cfg.lineWidth);
      ctx.beginPath();
      ctx.moveTo(0, ground_y);
      ctx.lineTo(width, ground_y);
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillText(`前排地线 Y1 = ${ground_y}（两侧可上4单位）`, 12, ground_y + 16);
    }

    if (cfg.showCenterLine) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(center_x, 0);
      ctx.lineTo(center_x, height);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.fillText(`CENTER_X = ${center_x}`, center_x + 6, 20);
    }

    if (cfg.showRangeLine && cfg.rangeMarkers?.length) {
      ctx.setLineDash([3, 5]);
      ctx.font = '11px sans-serif';
      for (const mk of cfg.rangeMarkers) {
        if (mk.x === center_x) continue;
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(mk.x, ground_y - 210);
        ctx.lineTo(mk.x, ground_y + 28);
        ctx.stroke();
        ctx.fillStyle = 'rgba(125, 211, 252, 0.85)';
        ctx.fillText(`${mk.label} (${mk.x})`, mk.x + 4, ground_y + 30);
      }
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // 3. Draw sorted renderables (objects + active FX by z-order)
  type DrawEntry =
    | { kind: 'obj'; z: number; data: EvaluatedObjectState }
    | { kind: 'fx'; z: number; data: EvaluatedStageFrame['fx'][number] };

  const entries: DrawEntry[] = [];
  for (const obj of frame.objects) {
    if (obj.visible) entries.push({ kind: 'obj', z: obj.z, data: obj });
  }
  for (const fx of frame.fx) {
    if (fx.visible) entries.push({ kind: 'fx', z: fx.z, data: fx });
  }
  entries.sort((a, b) => a.z - b.z);

  for (const entry of entries) {
    if (entry.kind === 'obj') {
      const obj = entry.data;
      drawSpriteFrame(
        ctx,
        project,
        obj.assetId,
        obj.actionName,
        obj.sourceFrame,
        obj.x,
        obj.y,
        obj.flip,
        obj.scale,
        obj.flashAmount,
        cache,
        1,
        Boolean(obj.flipY),
        obj.rotationDeg ?? 0
      );

      // Selected dashed box + 4 edge midpoint aspect-locked scale handles + rotation knob
      if (options.interactiveHandles && options.selectedObjectId === obj.id) {
        const box = getObjectSelectionBox(obj);
        ctx.save();
        ctx.translate(box.cx, box.cy);
        ctx.rotate(box.rotationRad);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(-box.halfW, -box.halfH, box.halfW * 2, box.halfH * 2);
        ctx.setLineDash([]);

        // Stem to top rotation handle
        ctx.beginPath();
        ctx.moveTo(0, -box.halfH);
        ctx.lineTo(0, -box.halfH - 22);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.restore();

        // 4 midpoint scale dots (locked aspect ratio)
        const scaleDots = [box.handles.top, box.handles.bottom, box.handles.left, box.handles.right];
        for (const p of scaleDots) {
          ctx.save();
          ctx.fillStyle = '#38bdf8';
          ctx.strokeStyle = '#0b1220';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // Top 360° rotate knob
        ctx.save();
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#0b1220';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(box.handles.rotate.x, box.handles.rotate.y, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    } else {
      const fx = entry.data;
      drawSpriteFrame(
        ctx,
        project,
        fx.assetId,
        fx.actionName,
        fx.sourceFrame,
        fx.x,
        fx.y,
        fx.flip,
        fx.scale,
        0,
        cache,
        fx.opacity
      );
      if (options.interactiveHandles && options.selectedFxId === fx.id) {
        ctx.save();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(fx.x - 56, fx.y - 56, 112, 112);
        ctx.restore();
      }
    }
  }

  // 4. Over-layer Guides: Parabola A-H-C, Foot dots (cyan), Weapon midline (magenta), Annotations
  if (showGuides) {
    // 4a. Projectile A-H-C parabolas
    if (cfg.showParabola) {
      for (const fx of project.fx) {
        if (fx.space !== 'projectile' || !fx.trajectory) continue;
        const traj = fx.trajectory;
        ctx.save();
        ctx.strokeStyle = cfg.parabolaColor || '#fbbf24';
        ctx.lineWidth = Math.max(1.5, cfg.lineWidth);
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        const steps = 36;
        for (let i = 0; i <= steps; i++) {
          const pt = sampleParabola(traj, i / steps);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // Draw A / H / C control points
        const pts: Array<[string, [number, number], number]> = [
          ['A 起点', traj.a, -14],
          ['H 顶点', traj.h, -18],
          ['C 终点', traj.c, -14],
        ];
        for (const [label, [px, py], dy] of pts) {
          const isSelected = options.selectedFxId === fx.id;
          ctx.fillStyle = isSelected ? '#f59e0b' : 'rgba(251, 191, 36, 0.9)';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, isSelected ? 8 : 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.font = 'bold 11px sans-serif';
          const tw = ctx.measureText(label).width + 8;
          const lx = px - tw / 2;
          const ly = py + dy - 12;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
          ctx.beginPath();
          ctx.roundRect(lx, ly, tw, 16, 3);
          ctx.fill();
          ctx.fillStyle = '#fef3c7';
          ctx.fillText(label, lx + 4, ly + 12);
        }
        ctx.restore();
      }
    }

    // 4b. Per-object clean text annotations (foot dots & weapon midlines removed per workbench redesign)
    for (const obj of frame.objects) {
      if (!obj.visible) continue;

      if (cfg.showLabels) {
        ctx.save();
        const tag = `${obj.id} · ${obj.actionName ?? '-'} #${obj.sourceFrame}`;
        ctx.font = '11px "JetBrains Mono", monospace';
        const tw = ctx.measureText(tag).width + 12;
        const tx = Math.max(8, Math.min(width - tw - 8, obj.x - tw / 2));
        const ty = Math.max(28, obj.y - 196 * obj.scale);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.beginPath();
        ctx.roundRect(tx, ty - 14, tw, 20, 4);
        ctx.fill();
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(tag, tx + 6, ty);
        ctx.restore();
      }
    }

    // 4c. Annotated top HUD banner inside guide video / preview
    if (cfg.showLabels || options.forceGuides) {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      ctx.fillRect(0, 0, width, 28);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '12px "JetBrains Mono", monospace';
      ctx.fillText(
        `TIME ${formatTimecode(frame.time)}  |  FRAME ${frame.outputFrame}/${frame.totalFrames} (${project.stage.fps}fps)${
          frame.inHitstop ? '  |  [停帧 HITSTOP]' : ''
        }`,
        14,
        18
      );
      ctx.restore();
    }
  }

  // Active event flash chip in annotated mode
  if (showGuides && frame.activeEvents.length > 0) {
    const names = frame.activeEvents.map((e) => e.note || e.type).join(' · ');
    ctx.save();
    ctx.fillStyle = 'rgba(239, 68, 68, 0.82)';
    ctx.font = 'bold 12px sans-serif';
    const w = ctx.measureText(names).width + 20;
    ctx.beginPath();
    ctx.roundRect(width - w - 14, 38, w, 24, 4);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(names, width - w - 4, 54);
    ctx.restore();
  }

  // Subtle honest placeholder notice when built-in stand-in assets are still used
  if (options.showPlaceholderBadge) {
    const usesPlaceholder = Object.values(project.assets).some((a) => a.sourceType === 'placeholder');
    if (usesPlaceholder && !options.forceClean) {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.beginPath();
      ctx.roundRect(12, height - 30, 324, 20, 3);
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '11px sans-serif';
      ctx.fillText('当前含占位示意素材（非原版 FFRS）· 导入本地原版即可替换', 20, height - 16);
      ctx.restore();
    }
  }

  ctx.restore();
}
