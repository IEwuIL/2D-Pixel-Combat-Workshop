import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ActionDefinition, WorkshopProject } from '../types/project';
import {
  deleteActionCell,
  duplicateActionCell,
  fpsToCellDurationS,
  getActionTotalDurationS,
  normalizeActionCells,
  recalcCellsToFps,
  sampleActionOutputFrames,
  updateCellDuration,
} from './timeModel';
import { parseAssetAtlasJson, validateImportedProject } from './importer';
import { createDemoProject } from './demoProject';
import { buildGodotSkillExport, buildPerformanceJson } from './exporter';
import { resolveSkillForTarget } from './skillRuntime';
import { applyTime } from './evaluator';

function makeSixFpsAction(frameCount: number): ActionDefinition {
  const dur = fpsToCellDurationS(6); // 0.1667s
  return {
    name: 'test_seq',
    fps: 6,
    frameCount,
    cellWidth: 100,
    cellHeight: 100,
    anchor: { x: 50, y: 90 },
    frames: Array.from({ length: frameCount }, (_, i) => ({
      x: i * 100,
      y: 0,
      w: 100,
      h: 100,
      duration_s: dur,
    })),
    cells: Array.from({ length: frameCount }, (_, i) => ({
      id: `cell_${i}`,
      frame: i,
      duration_s: dur,
    })),
  };
}

describe('Requirement A: Per-cell real-time duration_s semantics', () => {
  it('A1: 5 frames @6fps = 0.8333s; editing cell 5 to 1.0s => 1.6667s; changing preview FPS does not mutate duration', () => {
    const act = makeSixFpsAction(5);
    const total0 = getActionTotalDurationS(act);
    assert.ok(Math.abs(total0 - 5 / 6) < 0.001, `expected ~0.8333s, got ${total0}`);

    const edited = updateCellDuration(act, 4, 1.0);
    const total1 = getActionTotalDurationS(edited);
    assert.ok(Math.abs(total1 - (4 / 6 + 1.0)) < 0.001, `expected ~1.6667s, got ${total1}`);

    // Simulate switching project/preview FPS to 30 and 60 — cells[].duration_s MUST stay identical
    const project = createDemoProject();
    project.assets.unit0010.actions.test_seq = edited;
    project.stage.fps = 30;
    const durAt30 = getActionTotalDurationS(project.assets.unit0010.actions.test_seq);
    project.stage.fps = 60;
    const durAt60 = getActionTotalDurationS(project.assets.unit0010.actions.test_seq);

    assert.equal(durAt30, total1);
    assert.equal(durAt60, total1);
    assert.equal(project.assets.unit0010.actions.test_seq.cells?.[4].duration_s, 1.0);
  });

  it('A2: 4-frame clip with cell 4 = 4/6s (~0.6667s) occupies 20 frames @30fps and 40 frames @60fps', () => {
    let act = makeSixFpsAction(4);
    act = updateCellDuration(act, 3, 4 / 6);

    const out30 = sampleActionOutputFrames(act, 30);
    const out60 = sampleActionOutputFrames(act, 60);

    const count30Frame3 = out30.filter((f) => f === 3).length;
    const count60Frame3 = out60.filter((f) => f === 3).length;

    assert.equal(out30.length, Math.round(getActionTotalDurationS(act) * 30));
    assert.equal(out60.length, Math.round(getActionTotalDurationS(act) * 60));
    assert.equal(count30Frame3, 20, `expected 20 frames @30fps, got ${count30Frame3}`);
    assert.equal(count60Frame3, 40, `expected 40 frames @60fps, got ${count60Frame3}`);
  });

  it('A3: duplicate cell copies frame ref + duration_s and persists through save/reload/export', () => {
    let act = makeSixFpsAction(3);
    act = updateCellDuration(act, 1, 0.5);
    const beforeTotal = getActionTotalDurationS(act);

    const duplicated = duplicateActionCell(act, 1);
    assert.equal(duplicated.cells?.length, 4);
    assert.equal(duplicated.cells?.[2].frame, 1);
    assert.equal(duplicated.cells?.[2].duration_s, 0.5);
    assert.ok(Math.abs(getActionTotalDurationS(duplicated) - (beforeTotal + 0.5)) < 0.0002);

    // Ensure delete works and preserves at least 1 cell
    const deleted = deleteActionCell(duplicated, 2);
    assert.equal(deleted.cells?.length, 3);

    // Round-trip via JSON save -> validateImportedProject -> export
    const project = createDemoProject();
    project.assets.unit0010.actions.dup_test = duplicated;
    const raw = JSON.parse(JSON.stringify(project)) as WorkshopProject;
    const reloaded = validateImportedProject(raw);
    assert.equal(reloaded.error, undefined);
    assert.ok(reloaded.project);
    assert.equal(reloaded.project.assets.unit0010.actions.dup_test.cells?.length, 4);
    assert.equal(reloaded.project.assets.unit0010.actions.dup_test.cells?.[2].duration_s, 0.5);

    const perf = buildPerformanceJson(reloaded.project);
    assert.equal(perf.assets.unit0010.actions.dup_test.cells.length, 4);
    assert.equal(perf.assets.unit0010.actions.dup_test.cells[2].duration_s, 0.5);
  });

  it('A4: legacy project (only fps + frames, no cells) migrates cleanly with duration_s = 1/fps', () => {
    const legacy = createDemoProject();
    const act = legacy.assets.unit0010.actions.idle;
    delete act.cells;
    act.fps = 12;
    act.frames = act.frames.map((f) => {
      const { duration_s: _drop, ...rest } = f;
      return rest;
    });

    const migrated = validateImportedProject(JSON.parse(JSON.stringify(legacy)));
    assert.ok(migrated.project);
    const migAct = migrated.project.assets.unit0010.actions.idle;
    assert.equal(migAct.cells?.length, migAct.frameCount);
    assert.ok(Math.abs((migAct.cells?.[0].duration_s ?? 0) - 1 / 12) < 0.001);

    // Explicit recalc button helper
    const recalced = recalcCellsToFps(migAct, 24);
    assert.ok(Math.abs((recalced.cells?.[0].duration_s ?? 0) - 1 / 24) < 0.001);

    // Normalize helper works directly on legacy action too
    assert.equal(normalizeActionCells(act).length, act.frameCount);
  });

  it('A5: Pixelorama JSON parser handles ms / seconds / fps_fallback and warns on ambiguous small values', () => {
    const pixeloramaJson = {
      meta: { app: 'Pixelorama' },
      actions: {
        slash: {
          fps: 10,
          cellWidth: 64,
          cellHeight: 64,
          frames: [
            { x: 0, y: 0, w: 64, h: 64, duration: 200 },
            { x: 64, y: 0, w: 64, h: 64, duration: 100 },
          ],
        },
      },
    };
    const parsedAuto = parseAssetAtlasJson(pixeloramaJson, 'px_test', 128, 64, 'auto');
    assert.equal(parsedAuto.detectedUnit, 'ms');
    assert.equal(parsedAuto.actions.slash.cells?.[0].duration_s, 0.2);
    assert.equal(parsedAuto.actions.slash.cells?.[1].duration_s, 0.1);

    const parsedFallback = parseAssetAtlasJson(pixeloramaJson, 'px_test', 128, 64, 'fps_fallback');
    assert.equal(parsedFallback.detectedUnit, 'fps_fallback');
    assert.equal(parsedFallback.actions.slash.cells?.[0].duration_s, 0.1);

    const ambiguousJson = {
      actions: {
        weird: {
          fps: 10,
          cellWidth: 64,
          cellHeight: 64,
          frames: [{ x: 0, y: 0, w: 64, h: 64, duration: 0.5 }],
        },
      },
    };
    const parsedAmb = parseAssetAtlasJson(ambiguousJson, 'amb_test', 64, 64, 'auto');
    assert.ok(parsedAmb.warnings.length > 0, 'expected warning on ambiguous small duration');
    assert.equal(parsedAmb.actions.weird.cells?.[0].duration_s, 0.5);

    // Regression: 60 frames with duration=1 must produce ONE deduplicated warning, never 60 copies
    const manySmallFramesJson = {
      frames: Array.from({ length: 60 }, (_, i) => ({
        frame: { x: (i % 10) * 32, y: Math.floor(i / 10) * 32, w: 32, h: 32 },
        duration: 1,
      })),
    };
    const parsedMany = parseAssetAtlasJson(manySmallFramesJson, 'many_test', 320, 192, 'auto');
    const durWarnings = parsedMany.warnings.filter((w) => w.includes('时长数值较小'));
    assert.equal(durWarnings.length, 1, 'should deduplicate repeated small-duration warnings into one');
    assert.ok(durWarnings[0].includes('60 帧'), 'should report aggregated frame count');
  });
});

describe('Requirement B: ffrs.skill_performance v1 & 4-direction target resolution', () => {
  it('exports valid ffrs.skill_performance v1 with cells, spaces, follow flags, and return block', () => {
    const project = createDemoProject();
    const pkg = buildGodotSkillExport(project, { embedAtlasDataUrls: false });

    assert.equal(pkg.schema_id, 'ffrs.skill_performance');
    assert.equal(pkg.version, 1);
    assert.equal(pkg.meta.unit, 'seconds');
    assert.equal(pkg.skill.return.from, 'attack_end');
    assert.equal(pkg.skill.return.to, 'caster_home');
    assert.ok(pkg.skill.phases.length >= 4);
    assert.ok(pkg.assets.unit0010.actions.attack.cells.length > 0);
    assert.ok(pkg.assets.unit0010.actions.attack.total_duration_s > 0);
  });

  it('resolves dash endpoint, facing flip, hit FX, detached FX, and exact return across Up/Down/Left/Right targets', () => {
    const project = createDemoProject();
    // Add an explicit detached caster slash FX to verify follow: false stays put when caster retreats
    project.fx.push({
      id: 'fx_detached_slash',
      name: '脱离斩击',
      kind: 'fx',
      asset: 'hit_spark01',
      action: 'spark',
      t0: 2.3,
      t1: 3.6,
      space: 'caster',
      position: { x: 452, y: 400 },
      offset: { x: 30, y: -40 },
      flip: false,
      scale: 1,
      z: 25,
      loop: false,
      speed: 1,
      fps: 30,
      detachOnSpawn: true,
    });

    const pkg = buildGodotSkillExport(project);
    const casterHome = { x: 320, y: 452 };
    const stopDist = pkg.skill.target.dash_stop_distance_px;

    const directions = [
      { name: 'Up', target: { x: 320, y: 150 }, expectFlip: false },
      { name: 'Down', target: { x: 320, y: 720 }, expectFlip: false },
      { name: 'Left', target: { x: 50, y: 452 }, expectFlip: true },
      { name: 'Right', target: { x: 950, y: 452 }, expectFlip: false },
    ];

    for (const dir of directions) {
      const res = resolveSkillForTarget(pkg, casterHome, dir.target);

      // Facing flip
      assert.equal(res.facingFlip, dir.expectFlip, `${dir.name}: facingFlip mismatch`);

      // Dash endpoint distance from target must equal dashStopDistance
      const dashDistFromTarget = Math.hypot(
        dir.target.x - res.dashEndPos.x,
        dir.target.y - res.dashEndPos.y
      );
      assert.ok(
        Math.abs(dashDistFromTarget - stopDist) < 1.0,
        `${dir.name}: expected dash stop dist ${stopDist}, got ${dashDistFromTarget}`
      );

      // Hit FX lands relative to target (not hardcoded 890, 452)
      const hitDistFromTarget = Math.hypot(
        res.hitPoint.x - dir.target.x,
        res.hitPoint.y - dir.target.y
      );
      assert.ok(
        hitDistFromTarget < 150,
        `${dir.name}: hit FX too far from target (${hitDistFromTarget}px)`
      );

      // Detached FX stays at spawn coordinates while caster retreats
      const detached = res.fx.find((f) => f.id === 'fx_detached_slash');
      assert.ok(detached, 'detached FX missing');
      assert.equal(detached.follow, false);
      assert.equal(detached.laterX, detached.spawnX);
      assert.equal(detached.laterY, detached.spawnY);

      // Return lands exactly on casterHome
      const returnErr = Math.hypot(
        res.returnEndPos.x - casterHome.x,
        res.returnEndPos.y - casterHome.y
      );
      assert.ok(
        returnErr < 1.0,
        `${dir.name}: returnEndPos (${res.returnEndPos.x}, ${res.returnEndPos.y}) != casterHome (${casterHome.x}, ${casterHome.y})`
      );
    }
  });
});

describe('PR Workbench: clip.cells frame-by-frame copy/paste playback', () => {
  it('replays duplicated/pasted frame 3 continuously across slots while preserving real-time duration_s', () => {
    const project = createDemoProject();
    const act = makeSixFpsAction(4); // 4 frames @ 6fps (0.166667s each)
    project.assets.unit0010.actions.four_frame = act;

    const dur = fpsToCellDurationS(6);
    // Simulate copying frame 3 and pasting it over 6 consecutive slots (total 9 cells)
    const cells = [
      { id: 'c0', frame: 0, duration_s: dur },
      { id: 'c1', frame: 1, duration_s: dur },
      { id: 'c2', frame: 2, duration_s: dur },
      { id: 'c3', frame: 3, duration_s: dur },
      { id: 'c4', frame: 3, duration_s: dur },
      { id: 'c5', frame: 3, duration_s: dur },
      { id: 'c6', frame: 3, duration_s: dur },
      { id: 'c7', frame: 3, duration_s: dur },
      { id: 'c8', frame: 3, duration_s: dur },
    ];
    const totalS = cells.reduce((acc, c) => acc + c.duration_s, 0);

    project.clips = [
      {
        id: 'clip_cells_test',
        object: 'hero',
        action: 'four_frame',
        t0: 0,
        t1: totalS,
        loop: false,
        holdLastFrame: true,
        speed: 1,
        fps: 6,
        frame_mode: 'cell_durations',
        cells,
      },
    ];
    // Disable hitstop so time maps 1:1
    project.events = [];

    // Sample during first 3 slots => frames 0, 1, 2
    assert.equal(applyTime(project, dur * 0.5).objects.find((o) => o.id === 'hero')?.sourceFrame, 0);
    assert.equal(applyTime(project, dur * 1.5).objects.find((o) => o.id === 'hero')?.sourceFrame, 1);
    assert.equal(applyTime(project, dur * 2.5).objects.find((o) => o.id === 'hero')?.sourceFrame, 2);

    // Sample across all 6 pasted frame-3 slots => ALWAYS sourceFrame === 3
    for (let slot = 3; slot < 9; slot++) {
      const f = applyTime(project, dur * (slot + 0.5)).objects.find((o) => o.id === 'hero');
      assert.equal(f?.sourceFrame, 3, `slot ${slot} expected frame 3, got ${f?.sourceFrame}`);
      assert.equal(f?.sourceCellIndex, slot);
    }

    // Switching preview FPS from 30 -> 60 MUST NOT alter total seconds or cell durations
    project.stage.fps = 60;
    const fAt60 = applyTime(project, dur * 8.5).objects.find((o) => o.id === 'hero');
    assert.equal(fAt60?.sourceFrame, 3);
    assert.equal(fAt60?.cellDurationS, dur);
  });
});

