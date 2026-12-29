/** Where two pictures of the same size differ, as frames around what changed. */

export interface Area {
  /** Shares of the width and height, 0 to 1. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Side of a square that counts as changed or not, in pixels of the compared pictures. */
const TILE = 8;
/** Differences up to this are the drawing of an edge, not a change. */
const NOISE = 40;
/** Changed squares this near to each other belong together: along a line more than across lines. */
const BESIDE = 9;
const BELOW = 2;
const MOST = 12;

/**
 * Frames, the largest first. None when nearly everything differs: then a frame around it all
 * would say nothing.
 */
export function changedAreas(
  before: Uint8ClampedArray,
  after: Uint8ClampedArray,
  width: number,
  height: number,
): Area[] {
  const columns = Math.ceil(width / TILE);
  const rows = Math.ceil(height / TILE);
  const changed = new Uint8Array(columns * rows);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let most = 0;
      for (let c = 0; c < 4; c++)
        most = Math.max(most, Math.abs((before[i + c] as number) - (after[i + c] as number)));
      if (most > NOISE) changed[Math.floor(y / TILE) * columns + Math.floor(x / TILE)] = 1;
    }

  const areas: Area[] = [];
  const queue: number[] = [];
  for (let start = 0; start < changed.length; start++) {
    if (changed[start] !== 1) continue;
    let left = columns;
    let right = 0;
    let top = rows;
    let bottom = 0;
    changed[start] = 2;
    queue.push(start);
    while (queue.length) {
      const at = queue.pop() as number;
      const column = at % columns;
      const row = Math.floor(at / columns);
      left = Math.min(left, column);
      right = Math.max(right, column);
      top = Math.min(top, row);
      bottom = Math.max(bottom, row);
      for (let r = Math.max(0, row - BELOW); r <= Math.min(rows - 1, row + BELOW); r++)
        for (
          let c = Math.max(0, column - BESIDE);
          c <= Math.min(columns - 1, column + BESIDE);
          c++
        ) {
          const next = r * columns + c;
          if (changed[next] === 1) {
            changed[next] = 2;
            queue.push(next);
          }
        }
    }
    // A square of air, so that the frame does not touch what it shows.
    const x = Math.max(0, (left - 1) * TILE);
    const y = Math.max(0, (top - 1) * TILE);
    areas.push({
      x: x / width,
      y: y / height,
      width: (Math.min(width, (right + 2) * TILE) - x) / width,
      height: (Math.min(height, (bottom + 2) * TILE) - y) / height,
    });
  }
  const size = (a: Area) => a.width * a.height;
  if (areas.some((a) => size(a) > 0.8)) return [];
  return areas.sort((a, b) => size(b) - size(a)).slice(0, MOST);
}

const LONGEST = 1200;

/** The same for two files. Nothing when one cannot be drawn or their shapes differ. */
export async function changedBetween(before: Blob, after: Blob): Promise<Area[]> {
  const pictures = await Promise.all([before, after].map(load));
  const [a, b] = pictures;
  if (!a || !b) return [];
  const shape = (p: HTMLImageElement) => p.naturalWidth / p.naturalHeight;
  if (Math.abs(shape(a) / shape(b) - 1) > 0.005) return [];
  const scale = Math.min(1, LONGEST / Math.max(a.naturalWidth, a.naturalHeight));
  const width = Math.max(1, Math.round(a.naturalWidth * scale));
  const height = Math.max(1, Math.round(a.naturalHeight * scale));
  const [one, two] = [a, b].map((picture) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context?.drawImage(picture, 0, 0, width, height);
    return context?.getImageData(0, 0, width, height).data;
  });
  return one && two ? changedAreas(one, two, width, height) : [];
}

async function load(file: Blob): Promise<HTMLImageElement | null> {
  const url = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    return picture.naturalWidth ? picture : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
