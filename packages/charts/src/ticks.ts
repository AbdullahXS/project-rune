/**
 * Steps of an axis after Talbot, Lin and Hanrahan, "An Extension of Wilkinson's Algorithm for
 * Positioning Tick Labels on Axes" (2010). Every labelling worth considering is scored for round
 * steps, for how much of the axis the data fills, and for the number of steps; the best one wins.
 * Only labellings that reach over the data are looked at, so every mark ends between two lines.
 */

/** Steps people read easily, best first. */
const STEPS = [1, 5, 2, 2.5, 4, 3];
const WEIGHT = { simple: 0.25, cover: 0.2, dense: 0.55 };

export interface Steps {
  min: number;
  step: number;
  count: number;
}

const round = (v: number) => Number(v.toPrecision(12));

export function bestSteps(low: number, high: number, wanted: number): Steps {
  const span = high - low;
  const simplest = (q: number, j: number, zero: number) =>
    1 - q / (STEPS.length - 1) - (j - 1) + zero;
  const cover = (from: number, to: number) =>
    1 - (0.5 * ((high - to) ** 2 + (low - from) ** 2)) / (0.1 * span) ** 2;
  const coverMax = (long: number) => {
    const over = Math.max(0, (long - span) / 2);
    return 1 - over ** 2 / (0.1 * span) ** 2;
  };
  const dense = (k: number, from: number, to: number) => {
    const real = (k - 1) / (to - from);
    const ideal = (wanted - 1) / (Math.max(to, high) - Math.min(low, from));
    return 2 - Math.max(real / ideal, ideal / real);
  };
  const denseMax = (k: number) => (k >= wanted ? 2 - (k - 1) / (wanted - 1) : 1);
  let best: Steps | null = null;
  let top = -Infinity;
  // Each loop ends as soon as nothing after it can win any more.
  for (let j = 1; j <= 20; j++) {
    if (WEIGHT.simple * simplest(0, j, 1) + WEIGHT.cover + WEIGHT.dense < top) break;
    for (const [q, size] of STEPS.entries()) {
      const simple = simplest(q, j, 1);
      if (WEIGHT.simple * simple + WEIGHT.cover + WEIGHT.dense < top) break;
      for (let k = 2; k <= 50; k++) {
        if (WEIGHT.simple * simple + WEIGHT.cover + WEIGHT.dense * denseMax(k) < top) break;
        const from = Math.ceil(Math.log10(span / (k + 1) / (j * size)));
        for (let z = from; z < from + 20; z++) {
          const step = j * size * 10 ** z;
          const long = step * (k - 1);
          if (
            WEIGHT.simple * simple + WEIGHT.cover * coverMax(long) + WEIGHT.dense * denseMax(k) <
            top
          ) {
            break;
          }
          const unit = step / j;
          const first = Math.floor(high / unit + 1e-9) - (k - 1) * j;
          const last = Math.ceil(low / unit - 1e-9);
          for (let start = Math.max(first, last - k * j); start <= last + j; start++) {
            const min = start * unit;
            const max = min + long;
            if (min > low + span * 1e-9 || max < high - span * 1e-9) continue;
            const zero = min <= step * 1e-9 && max >= -step * 1e-9 && start % j === 0 ? 1 : 0;
            const score =
              WEIGHT.simple * simplest(q, j, zero) +
              WEIGHT.cover * cover(min, max) +
              WEIGHT.dense * dense(k, min, max);
            if (score > top + 1e-12) {
              top = score;
              best = { min: round(min), step: round(step), count: k };
            }
          }
        }
      }
    }
  }
  return best ?? { min: low, step: span || 1, count: 2 };
}

/** Digits after the point that a step needs. */
export function digitsOf(step: number): number {
  for (let d = 0; d < 6; d++) if (Math.abs(step - Number(step.toFixed(d))) < step * 1e-6) return d;
  return 6;
}
