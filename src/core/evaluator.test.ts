import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTime,
  cellPointToStage,
  computeEffectiveTime,
  computeParabolaBallistics,
  computeSourceFrame,
  sampleParabola,
  scanAnchorIssues,
  stagePointToCell,
} from './evaluator';
import { createDemoProject } from './demoProject';
import { buildPerformanceJson } from './exporter';
import { parseAssetAtlasJson, parseGuidePointsJson, validateImportedProject } from './importer';

test('60fps source action maps accurately by real time onto 30fps timeline', () => {
  const proj = createDemoProject();
  const action = proj.assets.unit0010.actions.attack;
  // At localTime = 0.1s with 60fps source & speed=1.0, frame should be 6 (NOT 3!)
  const f = computeSourceFrame(0.1, 1.0, action, 60, 1.0, false, 'source_fps', true);
  assert.equal(f, 6);
  // Hold last frame past clip end when loop=false
  const fEnd = computeSourceFrame(1.5, 1.0, action, 60, 1.0, false, 'source_fps', true);
  assert.equal(fEnd, action.frameCount - 1);
});

test('A-H-C parabola samples through A, H, C and exports exact ballistic vx/vy/g', () => {
  const traj = { a: [400, 356] as [number, number], h: [645, 224] as [number, number], c: [882, 362] as [number, number], tf: 0.85 };
  const pA = sampleParabola(traj, 0);
  const pH = sampleParabola(traj, 0.5);
  const pC = sampleParabola(traj, 1);
  assert.ok(Math.abs(pA.x - 400) < 1e-4 && Math.abs(pA.y - 356) < 1e-4);
  assert.ok(Math.abs(pH.x - 645) < 1e-4 && Math.abs(pH.y - 224) < 1e-4);
  assert.ok(Math.abs(pC.x - 882) < 1e-4 && Math.abs(pC.y - 362) < 1e-4);

  const b = computeParabolaBallistics(traj);
  assert.ok(b.g > 0, 'gravity should pull downward (+y in stage coords)');
  const endY = traj.a[1] + b.vy * traj.tf + 0.5 * b.g * traj.tf * traj.tf;
  assert.ok(Math.abs(endY - traj.c[1]) < 0.05);
});

test('cellPointToStage and stagePointToCell invert accurately with flip & scale', () => {
  const anchor = { x: 160, y: 260 };
  const stagePos = { x: 640, y: 452 };
  const cellPt = { x: 192, y: 210 };
  for (const flip of [false, true]) {
    for (const scale of [1, 2]) {
      const stagePt = cellPointToStage(cellPt, anchor, stagePos, flip, scale, 3, -2);
      const back = stagePointToCell(stagePt, anchor, stagePos, flip, scale, 3, -2);
      assert.ok(Math.abs(back.x - cellPt.x) < 1e-6);
      assert.ok(Math.abs(back.y - cellPt.y) < 1e-6);
    }
  }
});

test('hitstop window freezes effectiveTime accurately', () => {
  const events = [{ id: 'hs1', t: 2.65, type: 'hitstop' as const, duration: 0.1 }];
  const during = computeEffectiveTime(2.7, events);
  assert.equal(during.inHitstop, true);
  assert.ok(Math.abs(during.effectiveTime - 2.65) < 1e-4);
  const after = computeEffectiveTime(2.85, events);
  assert.equal(after.inHitstop, false);
  assert.ok(Math.abs(after.effectiveTime - 2.75) < 1e-4);
});

test('missing anchor frames never vanish and manual overrides preserve auto data', () => {
  const proj = createDemoProject();
  const issuesBefore = scanAnchorIssues(proj);
  assert.ok(issuesBefore.length >= 4, 'demo should expose intentionally flagged missing/suspect frames');

  // Find a missing hero attack frame
  const missingIssue = issuesBefore.find((i) => i.actionName === 'attack' && i.status === 'missing');
  assert.ok(missingIssue);

  const frameBefore = applyTime(proj, missingIssue.firstTime);
  const heroBefore = frameBefore.objects.find((o) => o.id === 'hero')!;
  assert.ok(heroBefore.footStagePoints.length >= 1, 'foot points must NOT disappear on missing frame');
  assert.equal(heroBefore.guideStatus, 'missing');

  // Patch manual override
  const fKey = String(missingIssue.sourceFrame);
  proj.guides.manual.unit0010 = {
    attack: {
      [fKey]: {
        foot: [{ x: 140, y: 260 }, { x: 185, y: 260 }],
        weapon: [{ x: 180, y: 180 }, { x: 240, y: 130 }],
        quality: 'ok',
      },
    },
  };

  // Auto entry remains untouched!
  assert.equal(proj.guides.auto.unit0010.attack[fKey].quality, 'missing');

  const frameAfter = applyTime(proj, missingIssue.firstTime);
  const heroAfter = frameAfter.objects.find((o) => o.id === 'hero')!;
  assert.equal(heroAfter.guideStatus, 'manual');
  assert.equal(heroAfter.guideSource, 'manual');
});

test('detachOnSpawn keeps FX anchored to spawn world spot when character retreats', () => {
  const proj = createDemoProject();
  // Add an object-bound FX with detachOnSpawn during hero retreat (t=3.1 -> 4.1, hero moves 650 -> 320)
  proj.fx.push({
    id: 'fx_detached',
    name: '残影刀光',
    kind: 'fx',
    asset: 'hit_spark01',
    action: 'spark',
    t0: 3.1,
    t1: 3.9,
    space: 'object',
    followObject: 'hero',
    position: { x: 0, y: 0 },
    offset: { x: 40, y: -50 },
    flip: false,
    scale: 1,
    z: 20,
    loop: false,
    speed: 1,
    fps: 30,
    detachOnSpawn: true,
  });

  const fStart = applyTime(proj, 3.1);
  const fLater = applyTime(proj, 3.8);
  const fxStart = fStart.fx.find((f) => f.id === 'fx_detached')!;
  const fxLater = fLater.fx.find((f) => f.id === 'fx_detached')!;
  assert.equal(fxStart.x, fxLater.x, 'detached FX X must stay frozen at spawn world coordinate');
  assert.equal(fxStart.y, fxLater.y, 'detached FX Y must stay frozen at spawn world coordinate');
});

test('performance.json export is self-contained and project roundtrip preserves fields', () => {
  const proj = createDemoProject();
  const perf = buildPerformanceJson(proj);
  assert.equal(perf.version, 1);
  assert.equal(perf.stage.width, 1280);
  assert.equal(perf.stage.height, 720);
  assert.equal(perf.stage.fps, 30);
  assert.equal(perf.stage.total_frames, 315);
  assert.equal(perf.notes.audio, 'none');
  const wind = perf.fx.find((f) => f.id === 'f_wind_blade');
  assert.ok(wind?.trajectory?.g && wind.trajectory.g > 0);

  const reimported = validateImportedProject(JSON.parse(JSON.stringify(proj)));
  assert.equal(reimported.error, undefined);
  assert.equal(reimported.project?.clips.length, proj.clips.length);
  assert.equal(reimported.project?.events.length, proj.events.length);
});

test('atlas JSON and guide_points.json parsers handle standard SS6 extracted formats', () => {
  const rawAtlas = {
    fps: 60,
    cellWidth: 320,
    cellHeight: 320,
    actions: {
      slash: {
        fps: 60,
        anchor: [160, 260],
        frames: [
          { x: 0, y: 0, w: 320, h: 320, foot: [[140, 260], [180, 260]] },
          { x: 320, y: 0, w: 320, h: 320 },
        ],
      },
    },
  };
  const parsed = parseAssetAtlasJson(rawAtlas, 'unit999', 640, 320);
  assert.equal(parsed.actions.slash.fps, 60);
  assert.equal(parsed.actions.slash.frameCount, 2);
  assert.equal(parsed.autoGuides.unit999.slash['0'].foot?.length, 2);

  const guides = parseGuidePointsJson({
    unit999: {
      slash: {
        '0': { foot: [[142, 260]], weapon: [[170, 180], [230, 140]] },
        '1': { quality: 'missing', reason: '遮挡' },
      },
    },
  });
  assert.equal(guides.unit999.slash['0'].quality, 'ok');
  assert.equal(guides.unit999.slash['1'].quality, 'missing');
});
