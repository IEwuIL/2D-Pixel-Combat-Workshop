import type {
  GodotSkillExportJson,
  PerformanceExportJson,
  WorkshopProject,
} from '../types/project';
import { computeParabolaBallistics, round4 } from './evaluator';
import { getActionTotalDurationS, normalizeActionCells } from './timeModel';

/**
 * Build self-contained performance.json (v1) compatible with Godot apply_time(t).
 * Now exports authoritative per-cell duration_s alongside backward-compatible fps & frame_count!
 */
export function buildPerformanceJson(project: WorkshopProject): PerformanceExportJson {
  const fps = Math.max(1, project.stage.fps || 30);
  const duration = round4(Math.max(0.1, project.stage.duration || 10.5));
  const totalFrames = Math.round(duration * fps);

  const assets: PerformanceExportJson['assets'] = {};
  for (const [id, asset] of Object.entries(project.assets)) {
    const actions: PerformanceExportJson['assets'][string]['actions'] = {};
    for (const [actName, actDef] of Object.entries(asset.actions)) {
      const cells = normalizeActionCells(actDef);
      actions[actName] = {
        fps: actDef.fps,
        frame_count: actDef.frameCount,
        cell_width: actDef.cellWidth,
        cell_height: actDef.cellHeight,
        anchor: [actDef.anchor.x, actDef.anchor.y],
        total_duration_s: getActionTotalDurationS(actDef),
        cells: cells.map((c) => ({ frame: c.frame, duration_s: c.duration_s })),
      };
    }
    assets[id] = {
      name: asset.name,
      category: asset.category,
      source_type: asset.sourceType,
      atlas: asset.atlasPath,
      json: asset.jsonPath,
      actions,
    };
  }

  const tracks: PerformanceExportJson['tracks'] = {};
  for (const [objId, tr] of Object.entries(project.tracks)) {
    tracks[objId] = {
      pos: [...tr.pos]
        .sort((a, b) => a.t - b.t)
        .map((k) => ({
          t: round4(k.t),
          x: Math.round(k.x),
          y: Math.round(k.y),
          easing: k.easing ?? 'linear',
          ...(k.easing === 'parabola' && k.apexOffset !== undefined
            ? { apex_offset: k.apexOffset }
            : {}),
          space: k.space ?? 'absolute',
          ...(k.relativeTo ? { relative_to: k.relativeTo } : {}),
          ...(k.offset ? { offset: [Math.round(k.offset.x), Math.round(k.offset.y)] as [number, number] } : {}),
          ...(k.approachDistance !== undefined ? { approach_distance: k.approachDistance } : {}),
          ...(k.phase ? { phase: k.phase } : {}),
        })),
      ...(tr.flip?.length ? { flip: tr.flip.map((k) => ({ t: round4(k.t), flip: k.flip })) } : {}),
      ...(tr.visible?.length
        ? { visible: tr.visible.map((k) => ({ t: round4(k.t), visible: k.visible })) }
        : {}),
      ...(tr.z?.length ? { z: tr.z.map((k) => ({ t: round4(k.t), z: k.z })) } : {}),
    };
  }

  const fx = project.fx.map((item) => {
    let trajectory = item.trajectory;
    if (trajectory) {
      const ballistics = computeParabolaBallistics(trajectory);
      trajectory = {
        a: [...trajectory.a],
        h: [...trajectory.h],
        c: [...trajectory.c],
        tf: round4(trajectory.tf),
        vx: ballistics.vx,
        vy: ballistics.vy,
        g: ballistics.g,
      };
    }
    return {
      id: item.id,
      name: item.name,
      kind: item.kind,
      asset: item.asset,
      action: item.action,
      t0: round4(item.t0),
      t1: round4(item.t1),
      duration_s: round4(Math.max(0.001, item.t1 - item.t0)),
      space: item.space,
      ...(item.followObject ? { follow_object: item.followObject } : {}),
      ...(item.targetObject ? { target_object: item.targetObject } : {}),
      position: [Math.round(item.position.x), Math.round(item.position.y)] as [number, number],
      ...(item.offset ? { offset: [Math.round(item.offset.x), Math.round(item.offset.y)] as [number, number] } : {}),
      flip: item.flip,
      scale: item.scale,
      z: item.z,
      loop: item.loop,
      speed: item.speed,
      fps: item.fps,
      ...(item.detachOnSpawn !== undefined ? { detach_on_spawn: item.detachOnSpawn } : {}),
      ...(trajectory ? { trajectory } : {}),
    };
  });

  return {
    version: 1,
    generator: 'FFRS 2D 战斗演出工坊',
    exportedAt: new Date().toISOString(),
    stage: {
      width: project.stage.width,
      height: project.stage.height,
      fps,
      ground_y: project.stage.ground_y,
      center_x: project.stage.center_x,
      duration,
      total_frames: totalFrames,
      background: project.stage.background,
      background_color: project.stage.backgroundColor,
    },
    assets,
    objects: project.objects.map((o) => ({
      id: o.id,
      name: o.name,
      kind: o.kind,
      role: o.role,
      asset: o.asset,
      flip: o.flip,
      scale: o.scale,
      z: o.z,
      visible: o.visible,
      initial_pos: [Math.round(o.initialPos.x), Math.round(o.initialPos.y)],
    })),
    clips: [...project.clips]
      .sort((a, b) => a.t0 - b.t0)
      .map((c) => ({
        id: c.id,
        object: c.object,
        action: c.action,
        t0: round4(c.t0),
        t1: round4(c.t1),
        duration_s: round4(Math.max(0.001, c.t1 - c.t0)),
        loop: c.loop,
        hold_last_frame: c.holdLastFrame,
        speed: c.speed,
        fps: c.fps,
        frame_mode: c.frame_mode,
        ...(c.phase ? { phase: c.phase } : {}),
      })),
    tracks,
    fx,
    events: [...project.events].sort((a, b) => a.t - b.t),
    guides: {
      auto: project.guides.config.autoPath || 'guide_points.json',
      auto_data: project.guides.auto,
      manual: project.guides.manual,
      show_in_clean: project.guides.config.show_in_clean,
      style: {
        foot_color: project.guides.config.footColor,
        weapon_color: project.guides.config.weaponColor,
        ground_color: project.guides.config.groundColor,
        parabola_color: project.guides.config.parabolaColor,
        line_width: project.guides.config.lineWidth,
        ruler_steps: project.guides.config.rulerSteps,
        fallback_policy: project.guides.config.fallbackPolicy,
      },
    },
    notes: {
      audio: 'none',
      coordinate_system: 'stage_top_left_y_down',
      time_unit: 'seconds',
      real_time_authoritative: true,
    },
  };
}

/**
 * Build Godot 4.7.2 reproducible Skill Performance package (Requirement B).
 * Schema ID: "ffrs.skill_performance" v1.
 */
export function buildGodotSkillExport(
  project: WorkshopProject,
  options: { embedAtlasDataUrls?: boolean } = {}
): GodotSkillExportJson {
  const fpsPreview = Math.max(1, project.stage.fps || 30);
  const durationS = round4(Math.max(0.1, project.stage.duration || 10.5));
  const totalFrames = Math.round(durationS * fpsPreview);

  const casterObj =
    project.objects.find((o) => o.id === project.skill?.casterObjectId) ??
    project.objects.find((o) => o.role === 'caster') ??
    project.objects.find((o) => o.kind === 'character') ??
    project.objects[0];
  const targetObj =
    project.objects.find((o) => o.id === project.skill?.targetObjectId) ??
    project.objects.find((o) => o.role === 'target') ??
    project.objects.find((o) => o.kind === 'monster') ??
    project.objects[1] ??
    project.objects[0];

  const casterHome = project.skill?.casterHome ?? casterObj?.initialPos ?? { x: 320, y: 452 };
  const nominalTarget = project.skill?.nominalTarget ?? targetObj?.initialPos ?? { x: 890, y: 452 };
  const dashStopDist = project.skill?.dashStopDistance ?? 220;

  const assets: GodotSkillExportJson['assets'] = {};
  for (const [id, asset] of Object.entries(project.assets)) {
    const actions: GodotSkillExportJson['assets'][string]['actions'] = {};
    for (const [actName, actDef] of Object.entries(asset.actions)) {
      const cells = normalizeActionCells(actDef);
      actions[actName] = {
        fps_default: actDef.fps,
        cell_width: actDef.cellWidth,
        cell_height: actDef.cellHeight,
        anchor: [actDef.anchor.x, actDef.anchor.y],
        total_duration_s: getActionTotalDurationS(actDef),
        imported_duration_unit: actDef.importedDurationUnit,
        cells: cells.map((c) => {
          const fr = actDef.frames[c.frame] ?? {
            x: 0,
            y: 0,
            w: actDef.cellWidth,
            h: actDef.cellHeight,
          };
          return {
            frame: c.frame,
            duration_s: c.duration_s,
            x: fr.x,
            y: fr.y,
            w: fr.w,
            h: fr.h,
            ...(fr.empty ? { empty: true } : {}),
          };
        }),
      };
    }
    assets[id] = {
      id,
      name: asset.name,
      category: asset.category,
      source_type: asset.sourceType,
      atlas: asset.atlasPath,
      ...(options.embedAtlasDataUrls && asset.atlasDataUrl
        ? { atlas_data_url: asset.atlasDataUrl }
        : {}),
      json: asset.jsonPath,
      actions,
    };
  }

  const tracks: GodotSkillExportJson['skill']['tracks'] = {};
  for (const [objId, tr] of Object.entries(project.tracks)) {
    tracks[objId] = {
      pos: [...tr.pos]
        .sort((a, b) => a.t - b.t)
        .map((k) => ({
          t_s: round4(k.t),
          x: Math.round(k.x),
          y: Math.round(k.y),
          easing: k.easing ?? 'linear',
          ...(k.easing === 'parabola' && k.apexOffset !== undefined
            ? { apex_offset: k.apexOffset }
            : {}),
          // Honest semantics: mark explicit 'absolute' if unspecified
          space: k.space ?? 'absolute',
          ...(k.relativeTo ? { relative_to: k.relativeTo } : {}),
          ...(k.offset
            ? { offset: [Math.round(k.offset.x), Math.round(k.offset.y)] as [number, number] }
            : {}),
          ...(k.approachDistance !== undefined ? { approach_distance: k.approachDistance } : {}),
          ...(k.phase ? { phase: k.phase } : {}),
        })),
      ...(tr.flip?.length
        ? { flip: tr.flip.map((k) => ({ t_s: round4(k.t), flip: k.flip })) }
        : {}),
      ...(tr.visible?.length
        ? { visible: tr.visible.map((k) => ({ t_s: round4(k.t), visible: k.visible })) }
        : {}),
    };
  }

  const retCfg = project.skill?.returnConfig ?? {
    from: 'attack_end' as const,
    to: 'caster_home' as const,
    easing: 'parabola' as const,
    apexOffset: -42,
    t0: 3.1,
    t1: 4.1,
  };

  return {
    schema_id: 'ffrs.skill_performance',
    version: 1,
    meta: {
      title: project.skill?.name ?? project.name,
      exported_at: new Date().toISOString(),
      unit: 'seconds',
      generator: 'FFRS 2D 战斗演出工坊',
      audio: 'none',
      coordinate_system: 'stage_top_left_y_down_2_5d_a_space',
    },
    stage: {
      width: project.stage.width,
      height: project.stage.height,
      ground_y: project.stage.ground_y,
      center_x: project.stage.center_x,
      fps_preview: fpsPreview,
      duration_s: durationS,
      total_frames_at_preview_fps: totalFrames,
    },
    assets,
    skill: {
      name: project.skill?.name ?? project.name,
      caster: {
        object_id: casterObj?.id ?? 'hero',
        home_px: [Math.round(casterHome.x), Math.round(casterHome.y)],
      },
      target: {
        object_id: targetObj?.id ?? 'monster',
        nominal_px: [Math.round(nominalTarget.x), Math.round(nominalTarget.y)],
        dash_stop_distance_px: dashStopDist,
      },
      phases: project.skill?.phases ?? [],
      objects: project.objects.map((o) => ({
        id: o.id,
        name: o.name,
        kind: o.kind,
        role:
          o.role ??
          (o.id === casterObj?.id ? 'caster' : o.id === targetObj?.id ? 'target' : 'neutral'),
        asset: o.asset,
        scale: o.scale,
        z: o.z,
        flip: o.flip,
        visible: o.visible,
      })),
      clips: [...project.clips]
        .sort((a, b) => a.t0 - b.t0)
        .map((c) => ({
          id: c.id,
          object: c.object,
          action: c.action,
          t0_s: round4(c.t0),
          t1_s: round4(c.t1),
          duration_s: round4(Math.max(0.001, c.t1 - c.t0)),
          loop: c.loop,
          hold_last_frame: c.holdLastFrame,
          speed: c.speed,
          frame_mode: c.frame_mode,
          ...(c.phase ? { phase: c.phase } : {}),
        })),
      tracks,
      fx: project.fx.map((item) => {
        let trajectory = item.trajectory;
        if (trajectory) {
          const b = computeParabolaBallistics(trajectory);
          trajectory = {
            a: [...trajectory.a],
            h: [...trajectory.h],
            c: [...trajectory.c],
            tf: round4(trajectory.tf),
            vx: b.vx,
            vy: b.vy,
            g: b.g,
          };
        }
        return {
          id: item.id,
          name: item.name,
          kind: item.kind,
          asset: item.asset,
          action: item.action,
          t0_s: round4(item.t0),
          duration_s: round4(Math.max(0.001, item.t1 - item.t0)),
          space: item.space,
          follow: item.detachOnSpawn === true ? false : item.space === 'caster' || item.space === 'object',
          ...(item.followObject ? { follow_object: item.followObject } : {}),
          ...(item.targetObject ? { target_object: item.targetObject } : {}),
          nominal_position_px: [Math.round(item.position.x), Math.round(item.position.y)],
          offset_px: [Math.round(item.offset?.x ?? 0), Math.round(item.offset?.y ?? 0)],
          flip: item.flip,
          scale: item.scale,
          z: item.z,
          loop: item.loop,
          ...(trajectory ? { trajectory } : {}),
        };
      }),
      events: [...project.events]
        .sort((a, b) => a.t - b.t)
        .map((ev) => ({
          id: ev.id,
          t_s: round4(ev.t),
          type: ev.type,
          ...(ev.source ? { source: ev.source } : {}),
          ...(ev.target ? { target: ev.target } : {}),
          ...(ev.duration !== undefined ? { duration_s: round4(ev.duration) } : {}),
          ...(ev.intensity !== undefined ? { value: ev.intensity } : {}),
          ...(ev.fxId ? { fx_id: ev.fxId } : {}),
          space: ev.space ?? (ev.target === targetObj?.id ? 'target' : ev.source === casterObj?.id ? 'caster' : 'world'),
          ...(ev.note ? { note: ev.note } : {}),
        })),
      return: {
        from: 'attack_end',
        to: 'caster_home',
        t0_s: round4(retCfg.t0),
        t1_s: round4(retCfg.t1),
        duration_s: round4(Math.max(0.001, retCfg.t1 - retCfg.t0)),
        easing: retCfg.easing,
        apex_offset: retCfg.apexOffset,
      },
    },
  };
}

/** Generate contact sheet sampling timestamps across key events and regular intervals */
export function buildContactSheetTimes(project: WorkshopProject, maxTiles = 16): number[] {
  const duration = Math.max(0.5, project.stage.duration);
  const fps = project.stage.fps || 30;
  const candidates = new Set<number>();

  candidates.add(0);
  candidates.add(Math.max(0, duration - 1 / fps));

  for (const ev of project.events) {
    if (ev.t >= 0 && ev.t <= duration) candidates.add(round4(Math.round(ev.t * fps) / fps));
  }
  for (const clip of project.clips) {
    if (clip.t0 >= 0 && clip.t0 <= duration) {
      candidates.add(round4(Math.round(clip.t0 * fps) / fps));
    }
  }
  for (const fx of project.fx) {
    const mid = (fx.t0 + fx.t1) / 2;
    if (mid >= 0 && mid <= duration) {
      candidates.add(round4(Math.round(mid * fps) / fps));
    }
  }

  const step = duration / Math.max(1, maxTiles - 1);
  for (let i = 0; i < maxTiles; i++) {
    const t = Math.min(duration - 1 / fps, i * step);
    candidates.add(round4(Math.round(Math.max(0, t) * fps) / fps));
  }

  const sorted = [...candidates].sort((a, b) => a - b);
  if (sorted.length <= maxTiles) return sorted;

  const out: number[] = [];
  for (let i = 0; i < maxTiles; i++) {
    const idx = Math.round((i * (sorted.length - 1)) / (maxTiles - 1));
    out.push(sorted[idx]);
  }
  return out;
}

/** Generate Chinese README_使用说明.md shipped inside the export package */
export function buildReadmeMarkdown(project: WorkshopProject): string {
  const perf = buildPerformanceJson(project);
  return `# FFRS 2D 战斗演出工坊 — 导出包使用说明

工程名称：**${project.name}**  
导出时间：${perf.exportedAt}  
画面规格：${perf.stage.width}×${perf.stage.height} / 预览 FPS ${perf.stage.fps} / 真实总时长 **${perf.stage.duration}s**  
时间权威：**真实秒数（每格 duration_s）**，切换预览/导出 FPS（6/12/24/30/60）绝不改变已有时长。

---

## 一、三步上手（无需写代码）

1. **打开工坊**：双击根目录 \`启动工坊.bat\`（或 \`npm run dev\`），打开 \`http://localhost:3000\`。
2. **逐格时长与技能编排**：
   - 在右侧「属性 → 逐格时长」中可直接修改任意一格的 \`duration_s\`（秒）、复制格/粘贴格（连同时长一起复制），或点击显式按钮「按当前 FPS 设为 1/FPS」。
   - 导入逐帧 PNG / Pixelorama JSON 时自动换算每格 \`duration_s\`（支持显式选择 \`ms / 秒 / 1÷FPS\` 单位）。
   - 在右侧「特效/事件 → 技能与相对目标」中查看施法者起点、目标占位、冲刺停距、回位方式（\`attack_end → caster_home\`）。
3. **预览与导出**：
   - 点击右上 **导出演出包**，可选择导出 FPS（24/30/60）生成同秒数 MP4 视频，并下载自包含 \`skill_performance.json\`（协议 \`ffrs.skill_performance\` v1）供 MainAI 接入 Godot 4.7.2。

---

## 二、真实时间与目标相对协议摘要

- **\`assets.*.actions.*.cells[]\`**：\`[{ frame, duration_s, x, y, w, h }]\`，总时长 = 所有 \`duration_s\` 之和。
- **\`skill.tracks.*.pos[]\`**：每个关键帧明确标注 \`space\`：\`caster_home\` / \`target_relative\` / \`attack_end\` / \`absolute\`。
- **\`skill.fx[]\`**：明确标注 \`space\`（\`world / caster / target / hit_point / object / projectile\`）与 \`follow\`（布尔值，默认生成即脱离施法者）。
- **\`skill.return\`**：固定 \`from: "attack_end", to: "caster_home"\`，保证从攻击结束实际位置跳回/走回施法者起点。
- 详细字段说明请见包内 \`SCHEMA_技能演出协议.md\`。
`;
}

/** Generate Windows launcher batch script text */
export function buildWindowsLauncherBat(): string {
  return `@echo off
chcp 65001 >nul
title FFRS 2D 战斗演出工坊
echo =========================================
echo   FFRS 2D 战斗演出工坊 (本地离线服务)
echo =========================================
echo.
if not exist node_modules (
  echo [1/2] 首次运行，正在安装本地依赖...
  call npm install
)
echo [2/2] 正在启动工坊服务：http://localhost:3000
start "" http://localhost:3000
call npm run dev
pause
`;
}

/** Generate SCHEMA_技能演出协议.md content bundled inside exported ZIPs */
export function buildSkillSchemaMarkdown(): string {
  return `# ffrs.skill_performance v1 — 技能演出导出协议

- \`schema_id\`: \`"ffrs.skill_performance"\`
- \`version\`: \`1\`
- \`meta.unit\`: \`"seconds"\`（真实秒数为权威时间基准）
- \`stage\`: \`width\`, \`height\`, \`ground_y\`, \`center_x\`, \`fps_preview\`, \`duration_s\`, \`total_frames_at_preview_fps\`
- \`assets.*.actions.*.cells[]\`: \`{ frame, duration_s, x, y, w, h, empty? }\`，动作真实总长 = 所有 \`duration_s\` 之和
- \`skill.caster\`: \`{ object_id, home_px: [x, y] }\`
- \`skill.target\`: \`{ object_id, nominal_px: [x, y], dash_stop_distance_px }\`
- \`skill.phases[]\`: 完整技能阶段（待机 → 前摇 → 冲刺 → 释放/命中 → 回位 → 待机）
- \`skill.tracks.*.pos[]\`: 每个关键帧包含 \`t_s\`, \`x\`, \`y\`, \`easing\`, \`space\`（\`caster_home | target_relative | attack_end | absolute\`）、可选 \`relative_to\`, \`offset\`, \`approach_distance\`, \`phase\`
- \`skill.fx[]\`: \`space\`（\`world | caster | target | hit_point | object | projectile\`）、\`follow\`（布尔值；\`detachOnSpawn=true\` 时 \`follow=false\`）、\`t0_s\`, \`duration_s\`, 可选 \`trajectory\`
- \`skill.events[]\`: \`t_s\`, \`type\`, \`space\`, \`value\`, \`duration_s\`, \`fx_id?\`, \`note?\`
- \`skill.return\`: \`{ from: "attack_end", to: "caster_home", t0_s, t1_s, duration_s, easing, apex_offset }\`

注：不确定的坐标一律诚实标注为 \`space: "absolute"\`，不伪装为相对坐标。
`;
}
