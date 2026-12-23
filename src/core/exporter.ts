import type { PerformanceExportJson, WorkshopProject } from '../types/project';
import { computeParabolaBallistics, round4 } from './evaluator';

/**
 * Build self-contained performance.json (v1) compatible with Godot apply_time(t).
 */
export function buildPerformanceJson(project: WorkshopProject): PerformanceExportJson {
  const fps = Math.max(1, project.stage.fps || 30);
  const duration = round4(Math.max(0.1, project.stage.duration || 10.5));
  const totalFrames = Math.round(duration * fps);

  const assets: PerformanceExportJson['assets'] = {};
  for (const [id, asset] of Object.entries(project.assets)) {
    const actions: PerformanceExportJson['assets'][string]['actions'] = {};
    for (const [actName, actDef] of Object.entries(asset.actions)) {
      actions[actName] = {
        fps: actDef.fps,
        frame_count: actDef.frameCount,
        cell_width: actDef.cellWidth,
        cell_height: actDef.cellHeight,
        anchor: [actDef.anchor.x, actDef.anchor.y],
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
        loop: c.loop,
        hold_last_frame: c.holdLastFrame,
        speed: c.speed,
        fps: c.fps,
        frame_mode: c.frame_mode,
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
    },
  };
}

/** Generate contact sheet sampling timestamps across key events and regular intervals */
export function buildContactSheetTimes(project: WorkshopProject, maxTiles = 16): number[] {
  const duration = Math.max(0.5, project.stage.duration);
  const fps = project.stage.fps || 30;
  const candidates = new Set<number>();

  // Always include start and near-end
  candidates.add(0);
  candidates.add(Math.max(0, duration - 1 / fps));

  // Include clip starts & midpoints and key events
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

  // Uniform fill if fewer than maxTiles
  const step = duration / Math.max(1, maxTiles - 1);
  for (let i = 0; i < maxTiles; i++) {
    const t = Math.min(duration - 1 / fps, i * step);
    candidates.add(round4(Math.round(Math.max(0, t) * fps) / fps));
  }

  const sorted = [...candidates].sort((a, b) => a - b);
  if (sorted.length <= maxTiles) return sorted;

  // Subsample evenly preserving first and last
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
画面规格：${perf.stage.width}×${perf.stage.height} / ${perf.stage.fps}fps / 总时长 ${perf.stage.duration}s（共 ${perf.stage.total_frames} 帧）  
音频说明：**无音频**（纯画面时间轴演出）

---

## 一、三步上手（无需写代码）

1. **打开工坊**：双击根目录 \`启动工坊.bat\`（或直接在浏览器打开本地地址）。
2. **导入素材与编排**：
   - 在左侧「素材库」点击 **导入素材**，选择原版提取的 PNG 图集 + 动作 JSON（或序列帧目录 PNG、背景图、\`guide_points.json\`）。
   - 将动作拖到下方 **30fps 时间轴**；在舞台上拖动角色/怪物/投射物 A-H-C 控制点。
   - 若右上提示「需人工补锚点」，点击舞台工具栏的 **补脚点** 或 **补武器线** 直接拖动补齐，并可一键复制到相邻帧或整段（手工数据写入 \`guides.manual\`，绝不覆盖原版自动数据）。
3. **预览与导出**：
   - 按 \`Space\` 播放/暂停，\`← / →\` 逐帧步进；点击「仅隐藏辅助线」可随时查看干净画面。
   - 点击右上角 **导出演出包**，一键导出 \`performance.json\`、干净版 MP4 视频、带辅助说明版 MP4 视频、关键帧联系表 PNG、可重新打开的工程文件与本说明文档。

---

## 二、\`performance.json\` 字段说明（给 MainAI 接入 Godot）

本文件是**自包含**的纯时间函数描述，对应 Godot \`battle_flow.gd\` 的 \`apply_time(t)\`：

- \`version\`: 协议版本号（当前固定 \`1\`）。
- \`stage\`: 舞台分辨率 \`width/height\`、输出帧率 \`fps\`（30）、地线 \`ground_y\`（默认 452）、中心线 \`center_x\`（默认 640）、总时长 \`duration\`（秒）与 \`total_frames\`。
- \`assets\`: 素材引用表（相对路径 \`atlas\` / \`json\`、动作原版 \`fps\`、\`frame_count\`、源画布 \`cell_width/cell_height\`、脚底/SS6 原点 \`anchor\`）。
- \`objects\`: 独立对象列表（角色、怪物、武器、特效、投射物、命中），包含 \`flip / scale / z / visible / initial_pos\`。
- \`clips\`: 动作片段。源 60fps 动作按 \`frame_mode: "source_fps"\` 以真实时间映射到 30fps 时间轴；\`hold_last_frame\` 控制末帧定格。
- \`tracks\`: 位置/翻转/可见性/层级关键帧，支持 \`linear / easeInOut / easeIn / easeOut / parabola / step\`。
- \`fx\`: 独立特效与投射物。支持绑定空间 \`world / object / target / hit_point / projectile\`；开启 \`detach_on_spawn\` 后生成即脱离角色，不会随后撤主角移动。投射物导出 \`a/h/c/tf\` 以及换算后的 \`vx/vy/g\`。
- \`events\`: 命中（\`hit\`）、受击（\`hurt\`）、停帧（\`hitstop\`）、镜头振动（\`camera_shake\`）、闪烁（\`flash\`）等标记。
- \`guides\`: 分离存储 \`auto_data\`（原始自动测量）与 \`manual\`（人工修补），以及辅助层配色/线宽/兜底策略配置。

### Godot 校验命令示例（ffmpeg）

\`\`\`bash
ffprobe -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate,nb_frames,duration -of default=noprint_wrappers=1 performance_clean.mp4
\`\`\`

---

## 三、已实现 / 未实现 / 已知限制清单

### 已实现（MVP）
- 素材导入（PNG 图集 + JSON、序列帧 PNG、背景图、\`guide_points.json\`、工程 JSON 重开）。
- 素材库分类筛选、搜索、逐帧预览播放与缺失/占位如实标注。
- 1280×720 舞台实时渲染，支持角色/怪物/特效/投射物/命中五类独立对象拖拽、翻转、层级、缩放。
- 30fps 时间轴（同时显示秒、30fps 成片帧号、源帧号与源 fps），支持拖拽移动片段、缩放时长、吸附帧、撤销/重做。
- 事件标记（hit / hurt / fx_trigger / camera_shake / hitstop / flash）及停帧/振动/闪烁实时预览。
- 独立空间绑定特效（\`detach_on_spawn\` 防止跟着后撤主角走）与 A-H-C 抛物线投射物可视化拖动。
- 非消失脚点与武器中位线辅助层：黄/红提示缺失帧、画布直接拖点修补、复制到相邻帧/整段、\`guides.manual\` 独立保存。
- 一键导出：\`performance.json\`、干净版视频、带辅助说明版视频（内置 ffmpeg H.264 编码 + 离线 WebM 兜底）、关键帧联系表 PNG、工程文件与本说明。

### 未实现 / 已知限制
- **示例素材说明**：当前内置示例为清晰的 **占位示意精灵表（非原版 FFRS 像素）**，因为原版素材位于制作人本机磁盘。导入本机原版 PNG+JSON 后即可完全替换。
- **音频轨道**：MVP 暂不含音效/BGM 时间轴，导出视频为无音频 MP4。
- **纯离线无后端模式**：若未通过 \`启动工坊.bat\`（Express+ffmpeg）启动，而仅双击静态 HTML 打开，视频导出将自动切换为浏览器原生 WebM，可使用包内附带的 ffmpeg 命令一键转为 H.264 MP4。
- **复杂骨骼变形**：聚焦原版逐帧 PNG 序列帧 + SS6 锚点，不支持 Mesh 网格蒙皮变形。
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
