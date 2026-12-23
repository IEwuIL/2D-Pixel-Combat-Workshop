import test from 'node:test';
import assert from 'node:assert/strict';
import { sliceSpriteSheetAuto, sliceSpriteSheetGrid } from './spriteSlicer.ts';

function createBuffer(w: number, h: number): Uint8ClampedArray {
  return new Uint8ClampedArray(w * h * 4);
}

function fillRect(
  buf: Uint8ClampedArray,
  imgW: number,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha = 255
) {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      const idx = (py * imgW + px) * 4;
      buf[idx] = 200;
      buf[idx + 1] = 120;
      buf[idx + 2] = 255;
      buf[idx + 3] = alpha;
    }
  }
}

test('sliceSpriteSheetAuto returns exact 3 tight bounding rects left-to-right', () => {
  const W = 120;
  const H = 40;
  const buf = createBuffer(W, H);
  fillRect(buf, W, 5, 6, 16, 20);
  fillRect(buf, W, 40, 8, 18, 22);
  fillRect(buf, W, 82, 4, 20, 24);

  const rects = sliceSpriteSheetAuto(buf, W, H, { threshold: 6, mergeDistance: 4 });
  assert.deepEqual(rects, [
    { x: 5, y: 6, w: 16, h: 20 },
    { x: 40, y: 8, w: 18, h: 22 },
    { x: 82, y: 4, w: 20, h: 24 },
  ]);
});

test('sliceSpriteSheetAuto merges detached small fragment within mergeDistance back into parent frame', () => {
  const W = 100;
  const H = 40;
  const buf = createBuffer(W, H);
  // Main frame 1 + small weapon tip fragment 3px to the right
  fillRect(buf, W, 10, 10, 20, 20);
  fillRect(buf, W, 33, 12, 4, 4); // gap = 3px (< mergeDistance 6), w=4 < threshold 8

  // Main frame 2 well separated
  fillRect(buf, W, 65, 10, 20, 20);

  const rects = sliceSpriteSheetAuto(buf, W, H, { threshold: 8, mergeDistance: 6 });
  assert.equal(rects.length, 2);
  assert.deepEqual(rects[0], { x: 10, y: 10, w: 27, h: 20 });
  assert.deepEqual(rects[1], { x: 65, y: 10, w: 20, h: 20 });
});

test('sliceSpriteSheetAuto excludes tiny isolated dust spec farther than mergeDistance when valid frames exist', () => {
  const W = 100;
  const H = 40;
  const buf = createBuffer(W, H);
  fillRect(buf, W, 5, 5, 18, 20);
  fillRect(buf, W, 60, 5, 2, 2); // isolated noise far away

  const rects = sliceSpriteSheetAuto(buf, W, H, { threshold: 8, mergeDistance: 5 });
  assert.deepEqual(rects, [{ x: 5, y: 5, w: 18, h: 20 }]);
});

test('sliceSpriteSheetAuto returns empty array for fully transparent buffer', () => {
  const buf = createBuffer(32, 32);
  assert.deepEqual(sliceSpriteSheetAuto(buf, 32, 32, { threshold: 4, mergeDistance: 4 }), []);
});

test('sliceSpriteSheetAuto handles multi-row sprite sheet ordering top-to-bottom left-to-right', () => {
  const W = 80;
  const H = 80;
  const buf = createBuffer(W, H);
  fillRect(buf, W, 4, 4, 16, 16);
  fillRect(buf, W, 40, 4, 16, 16);
  fillRect(buf, W, 4, 44, 16, 16);
  fillRect(buf, W, 40, 44, 16, 16);

  const rects = sliceSpriteSheetAuto(buf, W, H, { threshold: 4, mergeDistance: 2 });
  assert.deepEqual(rects, [
    { x: 4, y: 4, w: 16, h: 16 },
    { x: 40, y: 4, w: 16, h: 16 },
    { x: 4, y: 44, w: 16, h: 16 },
    { x: 40, y: 44, w: 16, h: 16 },
  ]);
});

test('sliceSpriteSheetGrid supports counts and cellSize modes', () => {
  const byCounts = sliceSpriteSheetGrid(128, 32, { mode: 'counts', cols: 4, rows: 1 });
  assert.deepEqual(byCounts, [
    { x: 0, y: 0, w: 32, h: 32 },
    { x: 32, y: 0, w: 32, h: 32 },
    { x: 64, y: 0, w: 32, h: 32 },
    { x: 96, y: 0, w: 32, h: 32 },
  ]);

  const bySize = sliceSpriteSheetGrid(100, 80, { mode: 'cellSize', cellWidth: 48, cellHeight: 40 });
  assert.deepEqual(bySize, [
    { x: 0, y: 0, w: 48, h: 40 },
    { x: 48, y: 0, w: 48, h: 40 },
    { x: 0, y: 40, w: 48, h: 40 },
    { x: 48, y: 40, w: 48, h: 40 },
  ]);
});
