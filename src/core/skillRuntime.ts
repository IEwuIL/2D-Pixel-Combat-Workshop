import type { GodotSkillExportJson, Point2D } from '../types/project';

export interface ResolvedSkillKeyframe {
  t_s: number;
  x: number;
  y: number;
  easing: string;
  space: string;
  phase?: string;
}

export interface ResolvedSkillFx {
  id: string;
  name: string;
  kind: string;
  space: string;
  follow: boolean;
  t0_s: number;
  duration_s: number;
  spawnX: number;
  spawnY: number;
  laterX: number;
  laterY: number;
}

export interface ResolvedSkillOutcome {
  casterHome: Point2D;
  targetPos: Point2D;
  facingFlip: boolean;
  dashEndPos: Point2D;
  attackEndPos: Point2D;
  returnStartPos: Point2D;
  returnEndPos: Point2D;
  hitPoint: Point2D;
  keyframes: ResolvedSkillKeyframe[];
  fx: ResolvedSkillFx[];
}

function interpolateKeyframes(keys: ResolvedSkillKeyframe[], t: number): Point2D {
  if (keys.length === 0) return { x: 0, y: 0 };
  if (t <= keys[0].t_s) return { x: keys[0].x, y: keys[0].y };
  const last = keys[keys.length - 1];
  if (t >= last.t_s) return { x: last.x, y: last.y };
  for (let i = 0; i < keys.length - 1; i++) {
    const k0 = keys[i];
    const k1 = keys[i + 1];
    if (t >= k0.t_s && t <= k1.t_s) {
      const span = Math.max(1e-6, k1.t_s - k0.t_s);
      const u = (t - k0.t_s) / span;
      return {
        x: k0.x + (k1.x - k0.x) * u,
        y: k0.y + (k1.y - k0.y) * u,
      };
    }
  }
  return { x: last.x, y: last.y };
}

/**
 * Pure Godot-equivalent target-relative skill resolver (Requirement B).
 * Recomputes caster dash endpoint, facing flip, hit FX, detached FX, and return-to-home
 * trajectory for ANY 2.5D A-space target location (up / down / left / right / diagonal).
 */
export function resolveSkillForTarget(
  pkg: GodotSkillExportJson,
  newCasterHome: Point2D,
  newTargetPos: Point2D
): ResolvedSkillOutcome {
  const casterId = pkg.skill.caster.object_id;
  const casterTrack = pkg.skill.tracks[casterId]?.pos ?? [];
  const stopDist = pkg.skill.target.dash_stop_distance_px || 120;

  const dx = newTargetPos.x - newCasterHome.x;
  const dy = newTargetPos.y - newCasterHome.y;
  const dist = Math.hypot(dx, dy);
  const dirX = dist > 1e-4 ? dx / dist : 1;
  const dirY = dist > 1e-4 ? dy / dist : 0;

  // Facing flip in A-space: false = facing right, true = facing left
  const facingFlip = dx < 0;

  // Dash stops `stopDist` px in front of the target along the caster->target vector
  const nominalDashStop: Point2D = {
    x: newTargetPos.x - dirX * stopDist,
    y: newTargetPos.y - dirY * stopDist,
  };

  let lastAttackEndPos: Point2D = { ...nominalDashStop };

  const resolvedKeys: ResolvedSkillKeyframe[] = [...casterTrack]
    .sort((a, b) => a.t_s - b.t_s)
    .map((kp) => {
      let x = kp.x;
      let y = kp.y;

      if (kp.space === 'caster_home') {
        x = newCasterHome.x + (kp.offset?.[0] ?? 0);
        y = newCasterHome.y + (kp.offset?.[1] ?? 0);
      } else if (kp.space === 'target_relative') {
        const d = kp.approach_distance ?? stopDist;
        const ox = kp.offset?.[0] ?? 0;
        const oy = kp.offset?.[1] ?? 0;
        // Scale horizontal/vertical offset relative to approach vector
        x = newTargetPos.x - dirX * d + ox * (facingFlip ? -1 : 1);
        y = newTargetPos.y - dirY * d + oy;
        lastAttackEndPos = { x, y };
      } else if (kp.space === 'attack_end') {
        x = lastAttackEndPos.x + (kp.offset?.[0] ?? 0);
        y = lastAttackEndPos.y + (kp.offset?.[1] ?? 0);
      } else {
        // Explicit 'absolute' — kept honestly absolute
        x = kp.x;
        y = kp.y;
      }

      return {
        t_s: kp.t_s,
        x: Math.round(x * 100) / 100,
        y: Math.round(y * 100) / 100,
        easing: kp.easing,
        space: kp.space,
        phase: kp.phase,
      };
    });

  const retT0 = pkg.skill.return.t0_s;
  const retT1 = pkg.skill.return.t1_s;
  const returnStartPos = interpolateKeyframes(resolvedKeys, retT0);
  const returnEndPos = interpolateKeyframes(resolvedKeys, retT1);

  const resolvedFx: ResolvedSkillFx[] = pkg.skill.fx.map((fx) => {
    const casterAtSpawn = interpolateKeyframes(resolvedKeys, fx.t0_s);
    const casterLater = interpolateKeyframes(resolvedKeys, fx.t0_s + fx.duration_s * 0.8);
    const ox = fx.offset_px[0] * (facingFlip ? -1 : 1);
    const oy = fx.offset_px[1];

    let spawnX = fx.nominal_position_px[0];
    let spawnY = fx.nominal_position_px[1];
    let laterX = spawnX;
    let laterY = spawnY;

    if (fx.space === 'target' || fx.space === 'hit_point') {
      spawnX = newTargetPos.x + ox;
      spawnY = newTargetPos.y + oy;
      laterX = spawnX;
      laterY = spawnY;
    } else if (fx.space === 'caster' || fx.space === 'object') {
      spawnX = casterAtSpawn.x + ox;
      spawnY = casterAtSpawn.y + oy;
      if (fx.follow) {
        laterX = casterLater.x + ox;
        laterY = casterLater.y + oy;
      } else {
        // Detached on spawn: stays fixed at spawn world position even if caster retreats!
        laterX = spawnX;
        laterY = spawnY;
      }
    } else if (fx.space === 'projectile') {
      // Scale projectile parabola A -> C from caster spawn to target!
      spawnX = casterAtSpawn.x + dirX * 40;
      spawnY = casterAtSpawn.y + dirY * 20 - 80;
      laterX = newTargetPos.x;
      laterY = newTargetPos.y - 80;
    } else {
      // world (absolute)
      spawnX = fx.nominal_position_px[0];
      spawnY = fx.nominal_position_px[1];
      laterX = spawnX;
      laterY = spawnY;
    }

    return {
      id: fx.id,
      name: fx.name,
      kind: fx.kind,
      space: fx.space,
      follow: fx.follow,
      t0_s: fx.t0_s,
      duration_s: fx.duration_s,
      spawnX: Math.round(spawnX * 100) / 100,
      spawnY: Math.round(spawnY * 100) / 100,
      laterX: Math.round(laterX * 100) / 100,
      laterY: Math.round(laterY * 100) / 100,
    };
  });

  const primaryHitFx = resolvedFx.find((f) => f.space === 'hit_point' || f.space === 'target');
  const hitPoint: Point2D = primaryHitFx
    ? { x: primaryHitFx.spawnX, y: primaryHitFx.spawnY }
    : { x: newTargetPos.x, y: newTargetPos.y };

  return {
    casterHome: newCasterHome,
    targetPos: newTargetPos,
    facingFlip,
    dashEndPos: nominalDashStop,
    attackEndPos: lastAttackEndPos,
    returnStartPos,
    returnEndPos,
    hitPoint,
    keyframes: resolvedKeys,
    fx: resolvedFx,
  };
}
