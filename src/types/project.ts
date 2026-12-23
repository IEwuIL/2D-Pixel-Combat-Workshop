export type ObjectKind = 'character' | 'monster' | 'weapon' | 'fx' | 'projectile' | 'hit';

export type EasingMode = 'linear' | 'easeInOut' | 'easeIn' | 'easeOut' | 'parabola' | 'step';

export type FrameMode = 'cell_durations' | 'source_fps' | 'fit_clip' | 'one_to_one';

export type FxSpace = 'world' | 'caster' | 'object' | 'target' | 'hit_point' | 'projectile';

export type PosSpace = 'absolute' | 'caster_home' | 'target_relative' | 'attack_end';

export type EventType = 'hit' | 'hurt' | 'death' | 'fx_trigger' | 'camera_shake' | 'hitstop' | 'flash' | 'note';

export type AssetSourceType = 'placeholder' | 'imported' | 'missing';

export interface Point2D {
  x: number;
  y: number;
}

export interface FrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Optional trimmed offset inside the source cell */
  ox?: number;
  oy?: number;
  /** Optional per-frame default duration in seconds (legacy/Pixelorama import) */
  duration_s?: number;
  /** Empty / placeholder flag preserved honestly from extraction */
  empty?: boolean;
  /** Note about missing or suspicious extraction */
  note?: string;
}

/**
 * Authoritative real-time cel/cell entry (Requirement A).
 * Every cell holds a frame reference + explicit duration_s in seconds (> 0, >= 0.001s).
 */
export interface ActionCell {
  id: string;
  /** Frame index inside ActionDefinition.frames / frameDataUrls */
  frame: number;
  /** Exact duration this cell is displayed, in seconds (> 0) */
  duration_s: number;
}

export interface ActionDefinition {
  name: string;
  label?: string;
  /** Default/legacy fps used ONLY for initial 1/fps conversion and compatibility */
  fps: number;
  frameCount: number;
  cellWidth: number;
  cellHeight: number;
  /** Origin/pivot inside the cell in pixels (commonly foot-center or SS6 center) */
  anchor: Point2D;
  /** Optional per-frame rectangles inside the atlas PNG */
  frames: FrameRect[];
  /**
   * Authoritative ordered cell timeline with per-cell duration_s (seconds).
   * Total action duration = sum(cells[i].duration_s).
   * Changing project/preview FPS NEVER mutates existing cell durations.
   */
  cells?: ActionCell[];
  /** Optional separate image data URLs when imported as loose PNG frame sequence */
  frameDataUrls?: string[];
  /** Optional per-frame Y correction (px) to prevent sinking/floating */
  yFix?: Record<number, number>;
  /** Optional per-frame X correction (px) to prevent horizontal weapon-bias jump */
  xFix?: Record<number, number>;
  /** Loop hint from source asset */
  defaultLoop?: boolean;
  /** Honest status flag */
  status?: 'ok' | 'missing' | 'placeholder';
  /** Unit metadata when imported from Pixelorama / Aseprite JSON */
  importedDurationUnit?: 'ms' | 'seconds' | 'fps_fallback' | 'legacy_fps';
}

export interface AssetDefinition {
  id: string;
  name: string;
  category: 'character' | 'monster' | 'fx' | 'weapon' | 'hit';
  sourceType: AssetSourceType;
  sourceLabel?: string;
  /** Relative path written into performance.json (e.g. "assets/unit0010.png") */
  atlasPath: string;
  /** Relative path written into performance.json (e.g. "assets/unit0010_anim.json") */
  jsonPath: string;
  /** Data URL or local object URL for runtime rendering inside the workshop */
  atlasDataUrl?: string;
  atlasWidth?: number;
  atlasHeight?: number;
  actions: Record<string, ActionDefinition>;
  missingNote?: string;
}

export interface GuideFramePoints {
  /** 1-2 foot/boot anchor points in cell-local pixel coordinates (relative to 320x320 top-left) */
  foot?: Point2D[];
  /** Optional weapon midline segment [start, end] in cell-local pixel coordinates */
  weapon?: [Point2D, Point2D];
  /** Optional per-frame vertical correction in stage px */
  y_fix?: number;
  /** Optional per-frame horizontal correction in stage px */
  x_fix?: number;
  /** Optional quality flag from auto-measurement */
  quality?: 'ok' | 'suspect' | 'missing';
  /** Human-readable reason if suspect or missing */
  reason?: string;
}

/** Indexed by assetId -> actionName -> frameIndex (string key in JSON) */
export type GuidePointsMap = Record<string, Record<string, Record<string, GuideFramePoints>>>;

export interface StageConfig {
  width: number;
  height: number;
  /** Preview / default sampling FPS (6/12/24/30/60). NEVER mutates existing cell duration_s. */
  fps: number;
  /** 前景地线 Y（默认 620，可放 4 个单位站位参考） */
  ground_y: number;
  /** 后景地线 Y（默认 500，可放 4 个单位站位参考） */
  ground_y_2?: number;
  center_x: number;
  duration: number;
  background: string;
  backgroundDataUrl?: string;
  backgroundColor: string;
}

export interface SceneObject {
  id: string;
  name: string;
  kind: ObjectKind;
  asset: string;
  flip: boolean;
  /** 垂直反转 */
  flipY?: boolean;
  /** 旋转角度（度，0~360） */
  rotationDeg?: number;
  /** 轨道锁定（类似 PR 锁轨，锁定后不可拖改删除） */
  locked?: boolean;
  scale: number;
  z: number;
  visible: boolean;
  initialPos: Point2D;
  /** Role in skill choreography (Requirement B) */
  role?: 'caster' | 'target' | 'neutral';
  /** Optional label shown in guide video */
  label?: string;
}

export interface ClipFrameCell {
  id: string;
  /** Source frame index inside the action */
  frame: number;
  /** Authoritative duration of this frame slot in seconds (> 0) */
  duration_s: number;
}

export interface TimelineClip {
  id: string;
  object: string;
  action: string;
  t0: number;
  t1: number;
  loop: boolean;
  holdLastFrame: boolean;
  speed: number;
  /** Legacy/default fps kept for backward compatibility */
  fps: number;
  frame_mode: FrameMode;
  label?: string;
  /** Optional phase label for skill export (idle/windup/dash/release/hit/return/recover) */
  phase?: string;
  /**
   * Optional per-slot frame-by-frame cells inside this timeline clip.
   * When present, playback/export samples directly from these cells so duplicating,
   * copying, pasting, or deleting individual frames works like Adobe PR / timeline cels.
   */
  cells?: ClipFrameCell[];
}

export interface PosKeyframe {
  id?: string;
  t: number;
  x: number;
  y: number;
  easing?: EasingMode;
  /** Peak height offset (negative = up) when easing === 'parabola' */
  apexOffset?: number;
  /** Coordinate space semantics for Godot target-relative reproduction (Requirement B) */
  space?: PosSpace;
  /** Referenced anchor object id when space is relative (e.g. 'monster' / 'hero') */
  relativeTo?: string;
  /** Explicit offset in px from the reference point (e.g. approach stop offset or dx/dy) */
  offset?: Point2D;
  /** When space === 'target_relative', stop distance in front of target along approach vector */
  approachDistance?: number;
  /** Skill phase annotation */
  phase?: 'idle' | 'windup' | 'dash' | 'release' | 'hit' | 'return' | 'recover';
}

export interface FlipKeyframe {
  id?: string;
  t: number;
  flip: boolean;
}

export interface VisibleKeyframe {
  id?: string;
  t: number;
  visible: boolean;
}

export interface ZKeyframe {
  id?: string;
  t: number;
  z: number;
}

export interface ObjectTrack {
  pos: PosKeyframe[];
  flip?: FlipKeyframe[];
  visible?: VisibleKeyframe[];
  z?: ZKeyframe[];
}

export interface ProjectileTrajectory {
  a: [number, number];
  h: [number, number];
  c: [number, number];
  tf: number;
  /** Derived ballistic parameters exported for Godot parity */
  vx?: number;
  vy?: number;
  g?: number;
}

export interface FxItem {
  id: string;
  name: string;
  kind: 'fx' | 'projectile' | 'hit';
  asset: string;
  action: string;
  t0: number;
  t1: number;
  space: FxSpace;
  /** Referenced object id when space is caster/object/target/hit_point */
  followObject?: string;
  /** Target object id for hit_point or projectile reference */
  targetObject?: string;
  /** World-space position when space === 'world' or nominal stage fallback */
  position: Point2D;
  offset?: Point2D;
  flip: boolean;
  scale: number;
  z: number;
  loop: boolean;
  speed: number;
  fps: number;
  /** True when the FX freezes its world position at spawn time t0 (never drags back with retreating caster) */
  detachOnSpawn?: boolean;
  trajectory?: ProjectileTrajectory;
  opacity?: number;
}

export interface TimelineEvent {
  id: string;
  t: number;
  type: EventType;
  target?: string;
  source?: string;
  /** Duration in seconds for shake/hitstop/flash */
  duration?: number;
  /** Magnitude in px for camera shake or flash alpha, or damage/event value */
  intensity?: number;
  /** Optional fx id triggered by this event */
  fxId?: string;
  /** Coordinate space semantics for Godot export */
  space?: 'target' | 'caster' | 'world';
  note?: string;
}

export interface SkillPhase {
  id: string;
  name: string;
  kind: 'idle' | 'windup' | 'dash' | 'release' | 'hit' | 'return' | 'recover';
  t0: number;
  t1: number;
}

export interface SkillConfig {
  schema_id: 'ffrs.skill_performance';
  name: string;
  casterObjectId: string;
  targetObjectId: string;
  /** Nominal caster start position on stage */
  casterHome: Point2D;
  /** Nominal target dummy position on stage */
  nominalTarget: Point2D;
  /** Approach stop distance in px in front of target during dash */
  dashStopDistance: number;
  /** Return trajectory config: ALWAYS starts from actual attack_end and returns to caster_home */
  returnConfig: {
    from: 'attack_end';
    to: 'caster_home';
    easing: EasingMode;
    apexOffset: number;
    t0: number;
    t1: number;
  };
  /** High-level skill choreography phases */
  phases: SkillPhase[];
}

export interface GuideDisplayConfig {
  autoPath: string;
  show_in_clean: boolean;
  showGround: boolean;
  showCenterLine: boolean;
  showRuler: boolean;
  showFootPoints: boolean;
  showWeaponLine: boolean;
  showParabola: boolean;
  showLabels: boolean;
  showRangeLine: boolean;
  /** Hide guide lines only, keep characters visible */
  linesHiddenOnly: boolean;
  footColor: string;
  weaponColor: string;
  groundColor: string;
  parabolaColor: string;
  lineWidth: number;
  rulerSteps: number[];
  /** Optional attack range markers X coordinates */
  rangeMarkers: Array<{ label: string; x: number }>;
  /** Fallback policy when both manual & auto points are missing */
  fallbackPolicy: 'interpolate' | 'last_known' | 'anchor';
}

export interface AnimEditorCell {
  id: string;
  /** Image data URL stored in this cel (empty string/undefined = blank cel) */
  dataUrl?: string;
  /** Natural pixel width of this cel image */
  w: number;
  /** Natural pixel height of this cel image */
  h: number;
  /** Free position offset inside the animation editor canvas (never clipped out of bounds!) */
  offsetX: number;
  offsetY: number;
}

export interface AnimEditorTrack {
  id: string;
  name: string;
  /** Default track 1 cannot be deleted */
  isDefault?: boolean;
  visible: boolean;
  locked: boolean;
  opacity: number;
  cells: AnimEditorCell[];
}

export interface AnimEditorState {
  canvasWidth: number;
  canvasHeight: number;
  fps: number;
  selectedTrackId: string;
  selectedFrameIndex: number;
  tracks: AnimEditorTrack[];
}

export interface WorkshopProject {
  version: 1;
  name: string;
  updatedAt: string;
  stage: StageConfig;
  assets: Record<string, AssetDefinition>;
  objects: SceneObject[];
  clips: TimelineClip[];
  tracks: Record<string, ObjectTrack>;
  fx: FxItem[];
  events: TimelineEvent[];
  skill?: SkillConfig;
  animEditor?: AnimEditorState;
  guides: {
    auto: GuidePointsMap;
    manual: GuidePointsMap;
    config: GuideDisplayConfig;
  };
}

/** Evaluated result of a single object at time t */
export interface EvaluatedObjectState {
  id: string;
  name: string;
  kind: ObjectKind;
  assetId: string;
  actionName: string | null;
  clipId: string | null;
  visible: boolean;
  x: number;
  y: number;
  flip: boolean;
  flipY?: boolean;
  rotationDeg?: number;
  scale: number;
  z: number;
  sourceFrame: number;
  sourceCellIndex: number;
  cellDurationS: number;
  sourceFps: number;
  frameCount: number;
  cellWidth: number;
  cellHeight: number;
  anchor: Point2D;
  /** Flash intensity 0..1 from flash/hurt events */
  flashAmount: number;
  /** Resolved foot points in STAGE pixels */
  footStagePoints: Point2D[];
  /** Resolved weapon midline in STAGE pixels */
  weaponStageLine: [Point2D, Point2D] | null;
  /** Anchor guide status for the current frame */
  guideStatus: 'ok' | 'manual' | 'fallback' | 'suspect' | 'missing';
  guideSource: 'manual' | 'auto' | 'interpolated' | 'anchor_fallback' | 'none';
  guideReason?: string;
  yFix: number;
  xFix: number;
  isEmptyFrame: boolean;
}

export interface EvaluatedFxState {
  id: string;
  name: string;
  kind: 'fx' | 'projectile' | 'hit';
  assetId: string;
  actionName: string;
  space: FxSpace;
  visible: boolean;
  x: number;
  y: number;
  flip: boolean;
  scale: number;
  z: number;
  opacity: number;
  sourceFrame: number;
  sourceFps: number;
  frameCount: number;
  progress: number;
  trajectory?: ProjectileTrajectory;
}

export interface EvaluatedStageFrame {
  time: number;
  effectiveTime: number;
  outputFrame: number;
  totalFrames: number;
  inHitstop: boolean;
  cameraShake: Point2D;
  activeEvents: TimelineEvent[];
  objects: EvaluatedObjectState[];
  fx: EvaluatedFxState[];
  warnings: Array<{
    objectId: string;
    objectName: string;
    assetId: string;
    actionName: string;
    sourceFrame: number;
    status: 'suspect' | 'missing' | 'fallback';
    reason: string;
  }>;
}

/** Exported self-contained performance.json schema (v1, backward compatible + cells duration_s) */
export interface PerformanceExportJson {
  version: 1;
  generator: 'FFRS 2D 战斗演出工坊';
  exportedAt: string;
  stage: {
    width: number;
    height: number;
    fps: number;
    ground_y: number;
    center_x: number;
    duration: number;
    total_frames: number;
    background: string;
    background_color: string;
  };
  assets: Record<
    string,
    {
      name: string;
      category: string;
      source_type: AssetSourceType;
      atlas: string;
      json: string;
      actions: Record<
        string,
        {
          fps: number;
          frame_count: number;
          cell_width: number;
          cell_height: number;
          anchor: [number, number];
          total_duration_s: number;
          cells: Array<{ frame: number; duration_s: number }>;
        }
      >;
    }
  >;
  objects: Array<{
    id: string;
    name: string;
    kind: ObjectKind;
    role?: 'caster' | 'target' | 'neutral';
    asset: string;
    flip: boolean;
    scale: number;
    z: number;
    visible: boolean;
    initial_pos: [number, number];
  }>;
  clips: Array<{
    id: string;
    object: string;
    action: string;
    t0: number;
    t1: number;
    duration_s: number;
    loop: boolean;
    hold_last_frame: boolean;
    speed: number;
    fps: number;
    frame_mode: FrameMode;
    phase?: string;
  }>;
  tracks: Record<
    string,
    {
      pos: Array<{
        t: number;
        x: number;
        y: number;
        easing?: EasingMode;
        apex_offset?: number;
        space: PosSpace;
        relative_to?: string;
        offset?: [number, number];
        approach_distance?: number;
        phase?: string;
      }>;
      flip?: Array<{ t: number; flip: boolean }>;
      visible?: Array<{ t: number; visible: boolean }>;
      z?: Array<{ t: number; z: number }>;
    }
  >;
  fx: Array<{
    id: string;
    name: string;
    kind: 'fx' | 'projectile' | 'hit';
    asset: string;
    action: string;
    t0: number;
    t1: number;
    duration_s: number;
    space: FxSpace;
    follow_object?: string;
    target_object?: string;
    position: [number, number];
    offset?: [number, number];
    flip: boolean;
    scale: number;
    z: number;
    loop: boolean;
    speed: number;
    fps: number;
    detach_on_spawn?: boolean;
    trajectory?: ProjectileTrajectory;
  }>;
  events: TimelineEvent[];
  guides: {
    auto: string;
    auto_data: GuidePointsMap;
    manual: GuidePointsMap;
    show_in_clean: boolean;
    style: {
      foot_color: string;
      weapon_color: string;
      ground_color: string;
      parabola_color: string;
      line_width: number;
      ruler_steps: number[];
      fallback_policy: string;
    };
  };
  notes: {
    audio: 'none';
    coordinate_system: 'stage_top_left_y_down';
    time_unit: 'seconds';
    real_time_authoritative: true;
  };
}

/**
 * Godot-reproducible Skill Performance Package (Requirement B).
 * Self-contained with cells[].duration_s, relative-target semantics, return-to-caster-home,
 * and embedded or packaged asset references.
 */
export interface GodotSkillExportJson {
  schema_id: 'ffrs.skill_performance';
  version: 1;
  meta: {
    title: string;
    exported_at: string;
    unit: 'seconds';
    generator: 'FFRS 2D 战斗演出工坊';
    audio: 'none';
    coordinate_system: 'stage_top_left_y_down_2_5d_a_space';
  };
  stage: {
    width: number;
    height: number;
    ground_y: number;
    center_x: number;
    fps_preview: number;
    duration_s: number;
    total_frames_at_preview_fps: number;
  };
  assets: Record<
    string,
    {
      id: string;
      name: string;
      category: string;
      source_type: AssetSourceType;
      atlas: string;
      atlas_data_url?: string;
      json: string;
      actions: Record<
        string,
        {
          fps_default: number;
          cell_width: number;
          cell_height: number;
          anchor: [number, number];
          total_duration_s: number;
          imported_duration_unit?: string;
          cells: Array<{
            frame: number;
            duration_s: number;
            x: number;
            y: number;
            w: number;
            h: number;
            empty?: boolean;
          }>;
        }
      >;
    }
  >;
  skill: {
    name: string;
    caster: {
      object_id: string;
      home_px: [number, number];
    };
    target: {
      object_id: string;
      nominal_px: [number, number];
      dash_stop_distance_px: number;
    };
    phases: SkillPhase[];
    objects: Array<{
      id: string;
      name: string;
      kind: ObjectKind;
      role: 'caster' | 'target' | 'neutral';
      asset: string;
      scale: number;
      z: number;
      flip: boolean;
      visible: boolean;
    }>;
    clips: Array<{
      id: string;
      object: string;
      action: string;
      t0_s: number;
      t1_s: number;
      duration_s: number;
      loop: boolean;
      hold_last_frame: boolean;
      speed: number;
      frame_mode: FrameMode;
      phase?: string;
    }>;
    tracks: Record<
      string,
      {
        pos: Array<{
          t_s: number;
          x: number;
          y: number;
          easing: EasingMode;
          apex_offset?: number;
          space: PosSpace;
          relative_to?: string;
          offset?: [number, number];
          approach_distance?: number;
          phase?: string;
        }>;
        flip?: Array<{ t_s: number; flip: boolean }>;
        visible?: Array<{ t_s: number; visible: boolean }>;
      }
    >;
    fx: Array<{
      id: string;
      name: string;
      kind: 'fx' | 'projectile' | 'hit';
      asset: string;
      action: string;
      t0_s: number;
      duration_s: number;
      space: FxSpace;
      follow: boolean;
      follow_object?: string;
      target_object?: string;
      nominal_position_px: [number, number];
      offset_px: [number, number];
      flip: boolean;
      scale: number;
      z: number;
      loop: boolean;
      trajectory?: ProjectileTrajectory;
    }>;
    events: Array<{
      id: string;
      t_s: number;
      type: EventType;
      source?: string;
      target?: string;
      duration_s?: number;
      value?: number;
      fx_id?: string;
      space: 'target' | 'caster' | 'world';
      note?: string;
    }>;
    return: {
      from: 'attack_end';
      to: 'caster_home';
      t0_s: number;
      t1_s: number;
      duration_s: number;
      easing: EasingMode;
      apex_offset: number;
    };
  };
}
