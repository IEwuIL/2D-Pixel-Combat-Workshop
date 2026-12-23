export type ObjectKind = 'character' | 'monster' | 'weapon' | 'fx' | 'projectile' | 'hit';

export type EasingMode = 'linear' | 'easeInOut' | 'easeIn' | 'easeOut' | 'parabola' | 'step';

export type FrameMode = 'source_fps' | 'fit_clip' | 'one_to_one';

export type FxSpace = 'world' | 'object' | 'target' | 'hit_point' | 'projectile';

export type EventType = 'hit' | 'hurt' | 'fx_trigger' | 'camera_shake' | 'hitstop' | 'flash' | 'note';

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
  /** Empty / placeholder flag preserved honestly from extraction */
  empty?: boolean;
  /** Note about missing or suspicious extraction */
  note?: string;
}

export interface ActionDefinition {
  name: string;
  label?: string;
  fps: number;
  frameCount: number;
  cellWidth: number;
  cellHeight: number;
  /** Origin/pivot inside the cell in pixels (commonly foot-center or SS6 center) */
  anchor: Point2D;
  /** Optional per-frame rectangles inside the atlas PNG */
  frames: FrameRect[];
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
  fps: number;
  ground_y: number;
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
  scale: number;
  z: number;
  visible: boolean;
  initialPos: Point2D;
  /** Optional label shown in guide video */
  label?: string;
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
  fps: number;
  frame_mode: FrameMode;
  label?: string;
}

export interface PosKeyframe {
  id?: string;
  t: number;
  x: number;
  y: number;
  easing?: EasingMode;
  /** Peak height offset (negative = up) when easing === 'parabola' */
  apexOffset?: number;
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
  /** Referenced object id when space is object/target/hit_point */
  followObject?: string;
  /** Target object id for hit_point or projectile reference */
  targetObject?: string;
  /** World-space position when space === 'world' or offset when bound */
  position: Point2D;
  offset?: Point2D;
  flip: boolean;
  scale: number;
  z: number;
  loop: boolean;
  speed: number;
  fps: number;
  /** True when the FX should freeze its world position at spawn time t0 */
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
  /** Magnitude in px for camera shake or flash alpha */
  intensity?: number;
  /** Optional fx id triggered by this event */
  fxId?: string;
  note?: string;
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
  scale: number;
  z: number;
  sourceFrame: number;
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

/** Exported self-contained performance.json schema (v1) */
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
        }
      >;
    }
  >;
  objects: Array<{
    id: string;
    name: string;
    kind: ObjectKind;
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
    loop: boolean;
    hold_last_frame: boolean;
    speed: number;
    fps: number;
    frame_mode: FrameMode;
  }>;
  tracks: Record<
    string,
    {
      pos: Array<{ t: number; x: number; y: number; easing?: EasingMode; apex_offset?: number }>;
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
  };
}
