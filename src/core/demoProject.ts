import type { ActionCell, ActionDefinition, AssetDefinition, GuidePointsMap, WorkshopProject } from '../types/project';
import { fpsToCellDurationS } from './timeModel';

const CELL = 320;
const ANCHOR = { x: 160, y: 260 };

/** Helper to generate uniform grid rects for an action */
function makeFrames(count: number, row = 0, emptyIndices: number[] = [], defaultFps = 30) {
  const dur = fpsToCellDurationS(defaultFps);
  return Array.from({ length: count }, (_, i) => ({
    x: i * CELL,
    y: row * CELL,
    w: CELL,
    h: CELL,
    duration_s: dur,
    empty: emptyIndices.includes(i),
    note: emptyIndices.includes(i) ? '占位空帧示意' : undefined,
  }));
}

function makeCells(count: number, defaultFps: number): ActionCell[] {
  const dur = fpsToCellDurationS(defaultFps);
  return Array.from({ length: count }, (_, i) => ({
    id: `cell_${i}`,
    frame: i,
    duration_s: dur,
  }));
}

/**
 * Create the deterministic 10.5s demo battle performance project.
 * Matches the producer's exact battle flow:
 * 进场 -> 站位 -> 待机 -> 前进 -> 普攻 -> 命中/停帧 -> 受击 -> 后撤 -> 施法 -> 风刃抛物线 -> 怪物死亡 -> 胜利循环
 *
 * All built-in sprite assets are honestly flagged as sourceType: 'placeholder'
 * because original FFRS PNGs reside locally on the producer's machine.
 */
export function createDemoProject(): WorkshopProject {
  const heroActions: Record<string, ActionDefinition> = {
    step_front: {
      name: 'step_front',
      label: '前进 / 进场 (step_front)',
      fps: 60,
      frameCount: 12,
      cellWidth: CELL,
      cellHeight: CELL,
      anchor: { ...ANCHOR },
      frames: makeFrames(12, 0, [], 60),
      cells: makeCells(12, 60),
      defaultLoop: true,
      status: 'placeholder',
    },
    idle: {
      name: 'idle',
      label: '待机 (idle)',
      fps: 30,
      frameCount: 8,
      cellWidth: CELL,
      cellHeight: CELL,
      anchor: { ...ANCHOR },
      frames: makeFrames(8, 1, [], 30),
      cells: makeCells(8, 30),
      defaultLoop: true,
      status: 'placeholder',
    },
    attack: {
      name: 'attack',
      label: '普攻挥砍 (attack)',
      fps: 60,
      frameCount: 14,
      cellWidth: CELL,
      cellHeight: CELL,
      anchor: { ...ANCHOR },
      frames: makeFrames(14, 2, [], 60),
      cells: makeCells(14, 60),
      yFix: { 9: -2, 10: -3 },
      defaultLoop: false,
      status: 'placeholder',
    },
    step_back: {
      name: 'step_back',
      label: '后撤 (step_back)',
      fps: 60,
      frameCount: 10,
      cellWidth: CELL,
      cellHeight: CELL,
      anchor: { ...ANCHOR },
      frames: makeFrames(10, 3, [], 60),
      cells: makeCells(10, 60),
      defaultLoop: false,
      status: 'placeholder',
    },
    cast: {
      name: 'cast',
      label: '施法吟唱 (cast)',
      fps: 30,
      frameCount: 10,
      cellWidth: CELL,
      cellHeight: CELL,
      anchor: { ...ANCHOR },
      frames: makeFrames(10, 4, [], 30),
      cells: makeCells(10, 30),
      defaultLoop: false,
      status: 'placeholder',
    },
    victory: {
      name: 'victory',
      label: '胜利循环 (victory)',
      fps: 30,
      frameCount: 8,
      cellWidth: CELL,
      cellHeight: CELL,
      anchor: { ...ANCHOR },
      frames: makeFrames(8, 5, [], 30),
      cells: makeCells(8, 30),
      defaultLoop: true,
      status: 'placeholder',
    },
  };

  const monsterActions: Record<string, ActionDefinition> = {
    idle: {
      name: 'idle',
      label: '待机呼吸 (idle)',
      fps: 30,
      frameCount: 8,
      cellWidth: CELL,
      cellHeight: CELL,
      anchor: { ...ANCHOR },
      frames: makeFrames(8, 0, [], 30),
      cells: makeCells(8, 30),
      defaultLoop: true,
      status: 'placeholder',
    },
    hurt: {
      name: 'hurt',
      label: '受击硬直 (hurt)',
      fps: 30,
      frameCount: 6,
      cellWidth: CELL,
      cellHeight: CELL,
      anchor: { ...ANCHOR },
      frames: makeFrames(6, 1, [], 30),
      cells: makeCells(6, 30),
      defaultLoop: false,
      status: 'placeholder',
    },
    death: {
      name: 'death',
      label: '死亡倒地 (death)',
      fps: 30,
      frameCount: 10,
      cellWidth: CELL,
      cellHeight: CELL,
      anchor: { ...ANCHOR },
      frames: makeFrames(10, 2, [9], 30),
      cells: makeCells(10, 30),
      defaultLoop: false,
      status: 'placeholder',
    },
  };

  const fxWaveActions: Record<string, ActionDefinition> = {
    fly: {
      name: 'fly',
      label: '风刃飞行 (fly)',
      fps: 30,
      frameCount: 6,
      cellWidth: 160,
      cellHeight: 160,
      anchor: { x: 80, y: 80 },
      frames: Array.from({ length: 6 }, (_, i) => ({ x: i * 160, y: 0, w: 160, h: 160, duration_s: fpsToCellDurationS(30) })),
      cells: makeCells(6, 30),
      defaultLoop: true,
      status: 'placeholder',
    },
  };

  const hitSparkActions: Record<string, ActionDefinition> = {
    spark: {
      name: 'spark',
      label: '命中火花 (spark)',
      fps: 30,
      frameCount: 6,
      cellWidth: 180,
      cellHeight: 180,
      anchor: { x: 90, y: 90 },
      frames: Array.from({ length: 6 }, (_, i) => ({ x: i * 180, y: 0, w: 180, h: 180, duration_s: fpsToCellDurationS(30) })),
      cells: makeCells(6, 30),
      defaultLoop: false,
      status: 'placeholder',
    },
  };

  const assets: Record<string, AssetDefinition> = {
    unit0010: {
      id: 'unit0010',
      name: '主角 unit0010 [占位]',
      category: 'character',
      sourceType: 'placeholder',
      sourceLabel: '占位示意（非原版 FFRS）',
      atlasPath: 'assets/unit0010_placeholder.png',
      jsonPath: 'assets/unit0010_anim.json',
      actions: heroActions,
      missingNote: '内置为可交互占位图集，请导入本机原版 unit0010.png + JSON 替换',
    },
    monster419: {
      id: 'monster419',
      name: '怪物 monster419 [占位]',
      category: 'monster',
      sourceType: 'placeholder',
      sourceLabel: '占位示意（非原版 FFRS）',
      atlasPath: 'assets/monster419_placeholder.png',
      jsonPath: 'assets/monster419_anim.json',
      actions: monsterActions,
      missingNote: '内置为可交互占位图集，请导入本机原版 monster419.png + JSON 替换',
    },
    weapon_common01: {
      id: 'weapon_common01',
      name: '风刃投射 weapon_common01 [占位]',
      category: 'fx',
      sourceType: 'placeholder',
      sourceLabel: '占位示意（非原版 FFRS）',
      atlasPath: 'assets/weapon_common01_placeholder.png',
      jsonPath: 'assets/weapon_common01.json',
      actions: fxWaveActions,
    },
    hit_spark01: {
      id: 'hit_spark01',
      name: '命中火花 hit_spark01 [占位]',
      category: 'hit',
      sourceType: 'placeholder',
      sourceLabel: '占位示意（非原版 FFRS）',
      atlasPath: 'assets/hit_spark01_placeholder.png',
      jsonPath: 'assets/hit_spark01.json',
      actions: hitSparkActions,
    },
  };

  // Build auto guide points matching the procedural mannequin poses,
  // with intentionally flagged missing/suspect frames during attack high-swing & backstep
  const autoGuides: GuidePointsMap = {
    unit0010: {
      step_front: {},
      idle: {},
      attack: {},
      step_back: {},
      cast: {},
      victory: {},
    },
    monster419: {
      idle: {},
      hurt: {},
      death: {},
    },
  };

  // hero step_front
  for (let i = 0; i < 12; i++) {
    const phase = (i / 12) * Math.PI * 2;
    const stride = Math.sin(phase) * 18;
    autoGuides.unit0010.step_front[String(i)] = {
      foot: [
        { x: Math.round(145 - stride), y: 260 },
        { x: Math.round(175 + stride), y: 260 },
      ],
      weapon: [
        { x: 175, y: 185 },
        { x: 222, y: 148 + Math.sin(phase) * 6 },
      ],
      quality: 'ok',
    };
  }

  // hero idle
  for (let i = 0; i < 8; i++) {
    const breath = Math.sin((i / 8) * Math.PI * 2) * 3;
    autoGuides.unit0010.idle[String(i)] = {
      foot: [
        { x: 144, y: 260 },
        { x: 176, y: 260 },
      ],
      weapon: [
        { x: 176, y: Math.round(188 + breath) },
        { x: 226, y: Math.round(140 + breath) },
      ],
      quality: 'ok',
    };
  }

  // hero attack (intentionally flag frames 5, 6, 7 as missing and frame 9 as suspect!)
  for (let i = 0; i < 14; i++) {
    if (i === 5 || i === 6 || i === 7) {
      autoGuides.unit0010.attack[String(i)] = {
        quality: 'missing',
        reason: '举刀大弧挥砍导致自动脚点与武器中线测量缺失，请手工补点或一键复制到整段',
      };
      continue;
    }
    if (i === 9) {
      autoGuides.unit0010.attack[String(i)] = {
        foot: [
          { x: 138, y: 262 },
          { x: 188, y: 262 },
        ],
        weapon: [
          { x: 196, y: 194 },
          { x: 280, y: 226 },
        ],
        quality: 'suspect',
        reason: '刀尖低于靴底基准线，自动锚点疑似受剑锋干扰，请核对并微调 y_fix',
      };
      continue;
    }
    const swing = i / 13;
    const wAngle = -2.2 + swing * 2.8;
    autoGuides.unit0010.attack[String(i)] = {
      foot: [
        { x: 138, y: 260 },
        { x: 184, y: 260 },
      ],
      weapon: [
        { x: 182, y: 180 },
        { x: Math.round(182 + Math.cos(wAngle) * 86), y: Math.round(180 + Math.sin(wAngle) * 86) },
      ],
      quality: 'ok',
    };
  }

  // hero step_back (frame 4 suspect)
  for (let i = 0; i < 10; i++) {
    const hop = Math.sin((i / 9) * Math.PI);
    autoGuides.unit0010.step_back[String(i)] = {
      foot:
        i === 4
          ? undefined
          : [
              { x: 146, y: Math.round(260 - hop * 18) },
              { x: 174, y: Math.round(260 - hop * 14) },
            ],
      weapon: [
        { x: 172, y: Math.round(184 - hop * 16) },
        { x: 220, y: Math.round(148 - hop * 16) },
      ],
      quality: i === 4 ? 'missing' : 'ok',
      reason: i === 4 ? '后撤腾空帧未检测到靴底接地带' : undefined,
    };
  }

  // hero cast
  for (let i = 0; i < 10; i++) {
    const raise = Math.sin((i / 9) * Math.PI);
    autoGuides.unit0010.cast[String(i)] = {
      foot: [
        { x: 142, y: 260 },
        { x: 178, y: 260 },
      ],
      weapon: [
        { x: 176, y: Math.round(170 - raise * 24) },
        { x: 200, y: Math.round(92 - raise * 22) },
      ],
      quality: 'ok',
    };
  }

  // hero victory
  for (let i = 0; i < 8; i++) {
    const bob = Math.sin((i / 8) * Math.PI * 2) * 3;
    autoGuides.unit0010.victory[String(i)] = {
      foot: [
        { x: 146, y: 260 },
        { x: 174, y: 260 },
      ],
      weapon: [
        { x: 162, y: Math.round(142 + bob) },
        { x: 162, y: Math.round(70 + bob) },
      ],
      quality: 'ok',
    };
  }

  // monster idle / hurt / death
  for (let i = 0; i < 8; i++) {
    autoGuides.monster419.idle[String(i)] = {
      foot: [
        { x: 132, y: 260 },
        { x: 188, y: 260 },
      ],
      weapon: [
        { x: 112, y: 178 },
        { x: 74, y: 214 },
      ],
      quality: 'ok',
    };
  }
  for (let i = 0; i < 6; i++) {
    autoGuides.monster419.hurt[String(i)] = {
      foot: [
        { x: 138, y: 260 },
        { x: 194, y: 260 },
      ],
      weapon: [
        { x: 120, y: 166 },
        { x: 86, y: 192 },
      ],
      quality: 'ok',
    };
  }
  for (let i = 0; i < 10; i++) {
    const collapse = i / 9;
    autoGuides.monster419.death[String(i)] = {
      foot:
        i === 9
          ? undefined
          : [
              { x: 134, y: 260 },
              { x: 192, y: 260 },
            ],
      weapon:
        i >= 7
          ? undefined
          : [
              { x: 120 + collapse * 20, y: 180 + collapse * 65 },
              { x: 82 + collapse * 20, y: 215 + collapse * 40 },
            ],
      quality: i === 9 ? 'missing' : 'ok',
      reason: i === 9 ? '末帧为消散空帧（原样保留并标注）' : undefined,
    };
  }

  return {
    version: 1,
    name: '示例演出_unit0010_vs_monster419',
    updatedAt: '2026-12-23T00:00:00.000Z',
    stage: {
      width: 1280,
      height: 720,
      fps: 30,
      ground_y: 452,
      ground_y_2: 372,
      center_x: 640,
      duration: 10.5,
      background: 'assets/bg_dungeon_placeholder.png',
      backgroundColor: '#131722',
    },
    assets,
    objects: [
      {
        id: 'monster',
        name: '怪物 monster419',
        kind: 'monster',
        role: 'target',
        asset: 'monster419',
        flip: false,
        scale: 1,
        z: 9,
        visible: true,
        initialPos: { x: 890, y: 452 },
        label: 'monster419',
      },
      {
        id: 'hero',
        name: '主角 unit0010',
        kind: 'character',
        role: 'caster',
        asset: 'unit0010',
        flip: false,
        scale: 1,
        z: 10,
        visible: true,
        initialPos: { x: 180, y: 452 },
        label: 'unit0010',
      },
    ],
    clips: [
      // Hero full battle flow (0.0 -> 10.5s)
      {
        id: 'c_h_enter',
        object: 'hero',
        action: 'step_front',
        t0: 0.0,
        t1: 1.0,
        loop: true,
        holdLastFrame: false,
        speed: 1,
        fps: 60,
        frame_mode: 'source_fps',
        label: '进场',
      },
      {
        id: 'c_h_idle1',
        object: 'hero',
        action: 'idle',
        t0: 1.0,
        t1: 1.7,
        loop: true,
        holdLastFrame: false,
        speed: 1,
        fps: 30,
        frame_mode: 'source_fps',
        label: '站位待机',
      },
      {
        id: 'c_h_rush',
        object: 'hero',
        action: 'step_front',
        t0: 1.7,
        t1: 2.2,
        loop: true,
        holdLastFrame: false,
        speed: 1.2,
        fps: 60,
        frame_mode: 'source_fps',
        label: '前进突击',
      },
      {
        id: 'c_h_atk',
        object: 'hero',
        action: 'attack',
        t0: 2.2,
        t1: 3.1,
        loop: false,
        holdLastFrame: true,
        speed: 0.65,
        fps: 60,
        frame_mode: 'source_fps',
        label: '普攻',
      },
      {
        id: 'c_h_back',
        object: 'hero',
        action: 'step_back',
        t0: 3.1,
        t1: 4.1,
        loop: false,
        holdLastFrame: true,
        speed: 0.55,
        fps: 60,
        frame_mode: 'source_fps',
        label: '后撤',
      },
      {
        id: 'c_h_cast',
        object: 'hero',
        action: 'cast',
        t0: 4.1,
        t1: 5.2,
        loop: false,
        holdLastFrame: true,
        speed: 0.45,
        fps: 30,
        frame_mode: 'source_fps',
        label: '施法吟唱',
      },
      {
        id: 'c_h_idle2',
        object: 'hero',
        action: 'idle',
        t0: 5.2,
        t1: 7.4,
        loop: true,
        holdLastFrame: false,
        speed: 1,
        fps: 30,
        frame_mode: 'source_fps',
        label: '观战待机',
      },
      {
        id: 'c_h_vic',
        object: 'hero',
        action: 'victory',
        t0: 7.4,
        t1: 10.5,
        loop: true,
        holdLastFrame: false,
        speed: 1,
        fps: 30,
        frame_mode: 'source_fps',
        label: '胜利循环',
      },

      // Monster flow
      {
        id: 'c_m_idle1',
        object: 'monster',
        action: 'idle',
        t0: 0.0,
        t1: 2.65,
        loop: true,
        holdLastFrame: false,
        speed: 1,
        fps: 30,
        frame_mode: 'source_fps',
        label: '待机',
      },
      {
        id: 'c_m_hurt1',
        object: 'monster',
        action: 'hurt',
        t0: 2.65,
        t1: 3.35,
        loop: false,
        holdLastFrame: true,
        speed: 0.5,
        fps: 30,
        frame_mode: 'source_fps',
        label: '普攻受击',
      },
      {
        id: 'c_m_idle2',
        object: 'monster',
        action: 'idle',
        t0: 3.35,
        t1: 5.85,
        loop: true,
        holdLastFrame: false,
        speed: 1,
        fps: 30,
        frame_mode: 'source_fps',
        label: '恢复待机',
      },
      {
        id: 'c_m_hurt2',
        object: 'monster',
        action: 'hurt',
        t0: 5.85,
        t1: 6.45,
        loop: false,
        holdLastFrame: true,
        speed: 0.55,
        fps: 30,
        frame_mode: 'source_fps',
        label: '技能受击',
      },
      {
        id: 'c_m_death',
        object: 'monster',
        action: 'death',
        t0: 6.45,
        t1: 8.2,
        loop: false,
        holdLastFrame: true,
        speed: 0.35,
        fps: 30,
        frame_mode: 'source_fps',
        label: '死亡消散',
      },
    ],
    tracks: {
      hero: {
        pos: [
          { id: 'kp_h0', t: 0.0, x: 100, y: 452, easing: 'easeOut', space: 'absolute', phase: 'idle' },
          { id: 'kp_h1', t: 1.0, x: 320, y: 452, easing: 'linear', space: 'caster_home', phase: 'idle' },
          { id: 'kp_h2', t: 1.7, x: 320, y: 452, easing: 'easeInOut', space: 'caster_home', phase: 'windup' },
          {
            id: 'kp_h3',
            t: 2.2,
            x: 650,
            y: 452,
            easing: 'linear',
            space: 'target_relative',
            relativeTo: 'monster',
            approachDistance: 240,
            offset: { x: 0, y: 0 },
            phase: 'dash',
          },
          {
            id: 'kp_h4',
            t: 3.1,
            x: 650,
            y: 452,
            easing: 'parabola',
            apexOffset: -42,
            space: 'attack_end',
            relativeTo: 'hero',
            offset: { x: 0, y: 0 },
            phase: 'release',
          },
          { id: 'kp_h5', t: 4.1, x: 320, y: 452, easing: 'linear', space: 'caster_home', phase: 'return' },
          { id: 'kp_h6', t: 10.5, x: 320, y: 452, easing: 'linear', space: 'caster_home', phase: 'recover' },
        ],
        flip: [{ id: 'kf_h0', t: 0.0, flip: false }],
      },
      monster: {
        pos: [
          { id: 'kp_m0', t: 0.0, x: 890, y: 452, easing: 'linear', space: 'target_relative', relativeTo: 'monster', approachDistance: 0 },
          { id: 'kp_m1', t: 2.65, x: 890, y: 452, easing: 'easeOut', space: 'target_relative', relativeTo: 'monster', approachDistance: 0 },
          { id: 'kp_m2', t: 2.85, x: 922, y: 452, easing: 'easeInOut', space: 'target_relative', relativeTo: 'monster', approachDistance: 0, offset: { x: 32, y: 0 } },
          { id: 'kp_m3', t: 3.25, x: 890, y: 452, easing: 'linear', space: 'target_relative', relativeTo: 'monster', approachDistance: 0 },
          { id: 'kp_m4', t: 5.85, x: 890, y: 452, easing: 'easeOut', space: 'target_relative', relativeTo: 'monster', approachDistance: 0 },
          { id: 'kp_m5', t: 6.1, x: 942, y: 452, easing: 'linear', space: 'target_relative', relativeTo: 'monster', approachDistance: 0, offset: { x: 52, y: 0 } },
        ],
        visible: [
          { id: 'kv_m0', t: 0.0, visible: true },
          { id: 'kv_m1', t: 8.2, visible: false },
        ],
      },
    },
    skill: {
      schema_id: 'ffrs.skill_performance',
      name: '示例完整技能：冲刺斩击+风刃',
      casterObjectId: 'hero',
      targetObjectId: 'monster',
      casterHome: { x: 320, y: 452 },
      nominalTarget: { x: 890, y: 452 },
      dashStopDistance: 240,
      returnConfig: {
        from: 'attack_end',
        to: 'caster_home',
        easing: 'parabola',
        apexOffset: -42,
        t0: 3.1,
        t1: 4.1,
      },
      phases: [
        { id: 'ph_idle', name: '待机站位', kind: 'idle', t0: 1.0, t1: 1.7 },
        { id: 'ph_windup', name: '前摇蓄力', kind: 'windup', t0: 1.7, t1: 2.2 },
        { id: 'ph_dash', name: '冲刺近身', kind: 'dash', t0: 1.7, t1: 2.2 },
        { id: 'ph_release', name: '挥砍释放/命中', kind: 'release', t0: 2.2, t1: 3.1 },
        { id: 'ph_return', name: '跳回施法者起点', kind: 'return', t0: 3.1, t1: 4.1 },
        { id: 'ph_recover', name: '施法与待机收尾', kind: 'recover', t0: 4.1, t1: 10.5 },
      ],
    },
    fx: [
      {
        id: 'f_atk_spark',
        name: '普攻命中火花',
        kind: 'hit',
        asset: 'hit_spark01',
        action: 'spark',
        t0: 2.65,
        t1: 3.05,
        space: 'hit_point',
        targetObject: 'monster',
        position: { x: 850, y: 375 },
        offset: { x: -40, y: -76 },
        flip: false,
        scale: 1,
        z: 20,
        loop: false,
        speed: 1,
        fps: 30,
        detachOnSpawn: true,
        opacity: 1,
      },
      {
        id: 'f_wind_blade',
        name: '风刃投射物 (A-H-C)',
        kind: 'projectile',
        asset: 'weapon_common01',
        action: 'fly',
        t0: 5.0,
        t1: 5.85,
        space: 'projectile',
        position: { x: 400, y: 360 },
        flip: false,
        scale: 1,
        z: 18,
        loop: true,
        speed: 1,
        fps: 30,
        detachOnSpawn: true,
        trajectory: {
          a: [400, 356],
          h: [645, 224],
          c: [882, 362],
          tf: 0.85,
        },
        opacity: 1,
      },
      {
        id: 'f_skill_spark',
        name: '技能命中爆光',
        kind: 'hit',
        asset: 'hit_spark01',
        action: 'spark',
        t0: 5.85,
        t1: 6.35,
        space: 'world',
        position: { x: 882, y: 362 },
        flip: true,
        scale: 1.3,
        z: 22,
        loop: false,
        speed: 0.8,
        fps: 30,
        detachOnSpawn: true,
        opacity: 1,
      },
    ],
    events: [
      {
        id: 'ev_hit1',
        t: 2.65,
        type: 'hit',
        source: 'hero',
        target: 'monster',
        duration: 0.16,
        fxId: 'f_atk_spark',
        note: '普攻命中',
      },
      {
        id: 'ev_stop1',
        t: 2.65,
        type: 'hitstop',
        target: 'monster',
        duration: 0.09,
        note: '普攻停帧 3 帧',
      },
      {
        id: 'ev_shake1',
        t: 2.65,
        type: 'camera_shake',
        duration: 0.18,
        intensity: 8,
        note: '轻震',
      },
      {
        id: 'ev_flash1',
        t: 2.65,
        type: 'flash',
        target: 'monster',
        duration: 0.16,
        intensity: 0.85,
        note: '受击闪白',
      },
      {
        id: 'ev_cast',
        t: 5.0,
        type: 'fx_trigger',
        source: 'hero',
        fxId: 'f_wind_blade',
        note: '发射风刃（脱离主角世界空间）',
      },
      {
        id: 'ev_hit2',
        t: 5.85,
        type: 'hit',
        source: 'f_wind_blade',
        target: 'monster',
        duration: 0.2,
        fxId: 'f_skill_spark',
        note: '风刃命中',
      },
      {
        id: 'ev_shake2',
        t: 5.85,
        type: 'camera_shake',
        duration: 0.26,
        intensity: 14,
        note: '技能重震',
      },
      {
        id: 'ev_flash2',
        t: 5.85,
        type: 'flash',
        target: 'monster',
        duration: 0.22,
        intensity: 1,
        note: '技能受击高闪',
      },
      {
        id: 'ev_death',
        t: 6.45,
        type: 'note',
        target: 'monster',
        note: '怪物进入死亡序列',
      },
    ],
    guides: {
      auto: autoGuides,
      manual: {},
      config: {
        autoPath: 'guide_points.json',
        show_in_clean: false,
        showGround: true,
        showCenterLine: true,
        showRuler: true,
        showFootPoints: true,
        showWeaponLine: true,
        showParabola: true,
        showLabels: true,
        showRangeLine: true,
        linesHiddenOnly: false,
        footColor: '#22d3ee',
        weaponColor: '#e879f9',
        groundColor: '#64748b',
        parabolaColor: '#fbbf24',
        lineWidth: 2,
        rulerSteps: [40, 80, 120, 160, 200],
        rangeMarkers: [
          { label: '站位', x: 320 },
          { label: '攻击点', x: 650 },
          { label: '中心', x: 640 },
        ],
        fallbackPolicy: 'interpolate',
      },
    },
  };
}
