/**
 * Pure RGBA sprite-sheet smart slicing & manual grid fallback algorithm.
 * Decoupled from DOM/Canvas so it can be unit tested directly via node:test.
 */

export interface SliceRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SmartSliceOptions {
  /** Minimum width or height (px) for a preliminary box to stand alone as an independent frame */
  threshold: number;
  /** Maximum gap (px) within which small fragments merge with each other or a neighbor */
  mergeDistance: number;
  /** Alpha cutoff (> alphaCutoff counts as opaque pixel). Defaults to 0. */
  alphaCutoff?: number;
}

export interface GridSliceOptions {
  mode: 'counts' | 'cellSize';
  cols?: number;
  rows?: number;
  cellWidth?: number;
  cellHeight?: number;
}

function rectGap(a: SliceRect, b: SliceRect): number {
  const dx = Math.max(0, Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)));
  const dy = Math.max(0, Math.max(a.y - (b.y + b.h), b.y - (a.y + b.h)));
  return Math.hypot(dx, dy);
}

function unionRect(a: SliceRect, b: SliceRect): SliceRect {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.w, b.x + b.w);
  const y1 = Math.max(a.y + a.h, b.y + b.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Find tight non-transparent bounding box inside a sub-region.
 * Returns null if the region is completely transparent.
 */
function tightBounds(
  rgba: Uint8ClampedArray | Uint8Array,
  imgW: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  alphaCutoff: number
): SliceRect | null {
  let minX = rx + rw;
  let minY = ry + rh;
  let maxX = -1;
  let maxY = -1;

  for (let y = ry; y < ry + rh; y++) {
    const rowOff = y * imgW * 4;
    for (let x = rx; x < rx + rw; x++) {
      if (rgba[rowOff + x * 4 + 3] > alphaCutoff) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/**
 * Split an axis span into contiguous non-empty intervals using fully transparent separator lines.
 */
function findOccupiedSpans(occupied: boolean[]): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  let start = -1;
  for (let i = 0; i < occupied.length; i++) {
    if (occupied[i] && start === -1) {
      start = i;
    } else if (!occupied[i] && start !== -1) {
      spans.push([start, i - 1]);
      start = -1;
    }
  }
  if (start !== -1) spans.push([start, occupied.length - 1]);
  return spans;
}

/**
 * Smart RGBA sprite sheet slicer:
 * 1. Scans alpha > alphaCutoff to find fully transparent separator rows & columns.
 * 2. Extracts tight bounding boxes for each preliminary occupied cell.
 * 3. Flags boxes with w < threshold || h < threshold as "small" fragments.
 * 4. Iteratively merges small fragments whose gap is < mergeDistance with each other
 *    or with the nearest neighbor box.
 * 5. Orders final frames top-to-bottom, left-to-right.
 */
export function sliceSpriteSheetAuto(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options: SmartSliceOptions
): SliceRect[] {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) return [];
  const alphaCutoff = options.alphaCutoff ?? 0;
  const threshold = Math.max(0, options.threshold || 0);
  const mergeDistance = Math.max(0, options.mergeDistance || 0);

  // Step 1: Detect non-empty rows
  const rowOcc = new Array<boolean>(height).fill(false);
  for (let y = 0; y < height; y++) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (rgba[rowOff + x * 4 + 3] > alphaCutoff) {
        rowOcc[y] = true;
        break;
      }
    }
  }

  const rowSpans = findOccupiedSpans(rowOcc);
  if (rowSpans.length === 0) return [];

  // Step 2: Within each row band, detect non-empty columns and extract tight bounding boxes
  const prelim: SliceRect[] = [];
  for (const [ry0, ry1] of rowSpans) {
    const colOcc = new Array<boolean>(width).fill(false);
    for (let x = 0; x < width; x++) {
      for (let y = ry0; y <= ry1; y++) {
        if (rgba[(y * width + x) * 4 + 3] > alphaCutoff) {
          colOcc[x] = true;
          break;
        }
      }
    }
    const colSpans = findOccupiedSpans(colOcc);
    for (const [rx0, rx1] of colSpans) {
      const box = tightBounds(rgba, width, rx0, ry0, rx1 - rx0 + 1, ry1 - ry0 + 1, alphaCutoff);
      if (box) prelim.push(box);
    }
  }

  // Step 3 & 4: Merge "too small" boxes (w < threshold || h < threshold) within mergeDistance
  const boxes = prelim.map((r) => ({ ...r }));
  let changed = true;
  let guard = 0;
  while (changed && guard < 2000) {
    changed = false;
    guard++;
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      const aSmall = a.w < threshold || a.h < threshold;
      if (!aSmall) continue;

      let bestIdx = -1;
      let bestDist = Infinity;
      for (let j = 0; j < boxes.length; j++) {
        if (i === j) continue;
        const d = rectGap(a, boxes[j]);
        if (d < mergeDistance && d < bestDist) {
          bestDist = d;
          bestIdx = j;
        }
      }

      if (bestIdx >= 0) {
        boxes[bestIdx] = unionRect(boxes[bestIdx], a);
        boxes.splice(i, 1);
        changed = true;
        break;
      }
    }
  }

  // Filter out any remaining tiny dust specs only if threshold > 0 AND at least one valid frame exists
  const largeEnough = boxes.filter((b) => b.w >= threshold && b.h >= threshold);
  const finalBoxes = largeEnough.length > 0 ? largeEnough : boxes;

  // Step 5: Sort by row band (vertical center overlap) then left-to-right
  finalBoxes.sort((a, b) => {
    const aMidY = a.y + a.h / 2;
    const bMidY = b.y + b.h / 2;
    const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (overlapY > Math.min(a.h, b.h) * 0.3) {
      return a.x - b.x;
    }
    return aMidY - bMidY;
  });

  return finalBoxes;
}

/**
 * Manual uniform grid slicing fallback when frames touch without transparent separator lines.
 */
export function sliceSpriteSheetGrid(
  width: number,
  height: number,
  options: GridSliceOptions
): SliceRect[] {
  if (width <= 0 || height <= 0) return [];
  let cols = 1;
  let rows = 1;
  let cellW = width;
  let cellH = height;

  if (options.mode === 'counts') {
    cols = Math.max(1, Math.floor(options.cols ?? 1));
    rows = Math.max(1, Math.floor(options.rows ?? 1));
    cellW = Math.floor(width / cols);
    cellH = Math.floor(height / rows);
  } else {
    cellW = Math.max(1, Math.floor(options.cellWidth ?? width));
    cellH = Math.max(1, Math.floor(options.cellHeight ?? height));
    cols = Math.max(1, Math.floor(width / cellW));
    rows = Math.max(1, Math.floor(height / cellH));
  }

  if (cellW <= 0 || cellH <= 0) return [];
  const rects: SliceRect[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      rects.push({
        x: c * cellW,
        y: r * cellH,
        w: cellW,
        h: cellH,
      });
    }
  }
  return rects;
}

/**
 * Browser helper: crop each SliceRect from an HTMLImageElement into an independent PNG data URL.
 */
export function cropImageByRects(
  img: HTMLImageElement,
  rects: SliceRect[]
): Array<{ rect: SliceRect; dataUrl: string }> {
  const out: Array<{ rect: SliceRect; dataUrl: string }> = [];
  for (const rect of rects) {
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, rect.w);
    cv.height = Math.max(1, rect.h);
    const ctx = cv.getContext('2d');
    if (!ctx) continue;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
    out.push({ rect, dataUrl: cv.toDataURL('image/png') });
  }
  return out;
}
