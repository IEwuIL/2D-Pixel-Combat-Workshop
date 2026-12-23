# FFRS 技能演出数据协议（`ffrs.skill_performance` v1）

本文档定义由 **FFRS 2D 战斗演出工坊** 导出的 `skill_performance.json` 数据结构，供 MainAI 在 **Godot 4.7.2** 中按真实时间与相对目标位置完整复现技能演出。

## 一、核心设计原则

1. **真实秒数权威（Requirement A）**：
   - 每个动作的 `cells[]` 逐格保存 `duration_s`（秒，浮点数，精度 `>= 0.001s` 且 `> 0`）。
   - 动作实际总时长 `total_duration_s = sum(cells[i].duration_s)`。
   - `fps_preview` 与 `fps_default` 仅表示预览/导出采样帧率与新导入帧的默认 `1/FPS` 转换值，**绝不**改变已保存的 `duration_s`。
2. **A 空间（斜俯视 / 2.5D 地面平面）目标相对语义（Requirement B）**：
   - 所有轨迹关键帧显式标注 `space`：
     - `caster_home`：相对于施法者起始位置 `home_px`（可带 `offset`）。
     - `target_relative`：相对于目标实际位置 `target_pos`，按施法者→目标方向向量退让 `approach_distance` 像素停步（支持目标在施法者上/下/左/右任意方向）。
     - `attack_end`：锁定攻击结束时的**实际位置**（用于回位起点，不回跳到硬编码坐标）。
     - `absolute`：明确的绝对舞台坐标（不伪装为相对语义）。
   - 左右朝向：当 `target.x < caster.x` 时 `flip = true`（朝左），否则 `flip = false`（朝右）。
3. **FX 空间绑定与脱离**：
   - `fx[].space`: `world` | `caster` | `object` | `target` | `hit_point` | `projectile`。
   - `fx[].follow`: 布尔值；`false` 表示在生成时刻 `t0_s` 锁定世界坐标并脱离角色，不会随后撤施法者被拉走。
4. **回位契约**：
   - `skill.return` 明确声明 `from: "attack_end"`、`to: "caster_home"`、`t0_s`、`t1_s`、`easing`、`apex_offset`。

## 二、顶层字段说明

```json
{
  "schema_id": "ffrs.skill_performance",
  "version": 1,
  "meta": {
    "title": "示例完整技能：冲刺斩击+风刃",
    "exported_at": "2026-12-23T...",
    "unit": "seconds",
    "generator": "FFRS 2D 战斗演出工坊",
    "audio": "none",
    "coordinate_system": "stage_top_left_y_down_2_5d_a_space"
  },
  "stage": {
    "width": 1280,
    "height": 720,
    "ground_y": 452,
    "center_x": 640,
    "fps_preview": 30,
    "duration_s": 10.5,
    "total_frames_at_preview_fps": 315
  },
  "assets": {
    "unit0010": {
      "id": "unit0010",
      "name": "主角 unit0010 [占位]",
      "atlas": "assets/unit0010_placeholder.png",
      "atlas_data_url": "data:image/png;base64,... (可选内嵌)",
      "actions": {
        "attack": {
          "fps_default": 60,
          "cell_width": 320,
          "cell_height": 320,
          "anchor": [160, 260],
          "total_duration_s": 0.2338,
          "cells": [
            { "frame": 0, "duration_s": 0.0167, "x": 0, "y": 640, "w": 320, "h": 320 }
          ]
        }
      }
    }
  },
  "skill": {
    "name": "示例完整技能：冲刺斩击+风刃",
    "caster": { "object_id": "hero", "home_px": [320, 452] },
    "target": { "object_id": "monster", "nominal_px": [890, 452], "dash_stop_distance_px": 240 },
    "phases": [
      { "id": "ph_idle", "name": "待机站位", "kind": "idle", "t0": 1.0, "t1": 1.7 }
    ],
    "tracks": {
      "hero": {
        "pos": [
          { "t_s": 2.2, "x": 650, "y": 452, "easing": "linear", "space": "target_relative", "relative_to": "monster", "approach_distance": 240, "phase": "dash" },
          { "t_s": 3.1, "x": 650, "y": 452, "easing": "parabola", "apex_offset": -42, "space": "attack_end", "relative_to": "hero", "phase": "release" },
          { "t_s": 4.1, "x": 320, "y": 452, "easing": "linear", "space": "caster_home", "phase": "return" }
        ]
      }
    },
    "fx": [
      {
        "id": "f_atk_spark",
        "space": "hit_point",
        "follow": false,
        "target_object": "monster",
        "t0_s": 2.65,
        "duration_s": 0.4,
        "offset_px": [-40, -76]
      }
    ],
    "events": [
      { "id": "ev_hit1", "t_s": 2.65, "type": "hit", "target": "monster", "space": "target" }
    ],
    "return": {
      "from": "attack_end",
      "to": "caster_home",
      "t0_s": 3.1,
      "t1_s": 4.1,
      "duration_s": 1.0,
      "easing": "parabola",
      "apex_offset": -42
    }
  }
}
```

## 三、Godot 4.7.2 运行时重算步骤（给 MainAI）

1. 读取 `new_caster_home` 与实际选中目标 `new_target_pos`。
2. 计算单位方向 `dir = (new_target_pos - new_caster_home).normalized()`；`flip = (new_target_pos.x < new_caster_home.x)`。
3. 依次解析 `skill.tracks[caster_id].pos`：
   - `caster_home` → `new_caster_home + offset`
   - `target_relative` → `new_target_pos - dir * approach_distance + mirrored_offset`（记录 `last_attack_end`）
   - `attack_end` → `last_attack_end + offset`
   - `absolute` → 直接使用 `x, y`
4. 解析 `skill.fx[]`：
   - `target` / `hit_point` → `new_target_pos + mirrored_offset`
   - `caster` / `object` → 若 `follow=false`，仅在 `t0_s` 采样施法者位置并固定世界坐标；若 `follow=true` 则实时跟随
   - `projectile` → 根据新起点 `caster(t0_s)` 与新终点 `new_target_pos` 重算抛物线
5. 播放动作时按真实秒累加 `cells[i].duration_s` 切帧，不再依赖固定帧率。
