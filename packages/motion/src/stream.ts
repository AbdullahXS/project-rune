import type { Animated, ParticlesProps } from "@rune/document";
import { numberAt } from "./interpolate.ts";

/** When each particle is born. Seconds count from the beginning of the stream. */
export interface Stream {
  /** Particles the steady flow has given off up to `s`. */
  born(s: number): number;
  /** When particle `n` of the flow is born. */
  birth(n: number): number;
  /** In order of time. */
  bursts: { t: number; count: number }[];
}

/** An animated rate is added up in steps of this length, always the same ones. */
const STEP = 1 / 240;
const MAX_STEPS = 200_000;

const known = new WeakMap<ParticlesProps, Map<number, Stream>>();

/** `begin` is the composition time of the beginning: keys of the rate are in composition time. */
export function streamOf(props: ParticlesProps, begin: number): Stream {
  let own = known.get(props);
  if (!own) {
    own = new Map();
    known.set(props, own);
  }
  let stream = own.get(begin);
  if (!stream) {
    stream = makeStream(props, begin);
    own.set(begin, stream);
  }
  return stream;
}

function makeStream(props: ParticlesProps, begin: number): Stream {
  const flow = flowOf(props.rate, begin);
  const life = (props.life[0] + props.life[1]) / 2;
  const bursts = [...(props.bursts ?? [])].sort((a, b) => a.t - b.t);
  // One share for the whole stream: leaving particles out only while it is crowded would make
  // them appear in the middle of their lives.
  const share = Math.min(1, props.max / Math.max(1, flow.peak * life + densest(bursts, life)));
  return {
    born: (s) => Math.floor(flow.area(s) * share + 1e-6),
    birth: (n) => flow.when((n + 1) / share),
    bursts: bursts.map((b) => ({ t: b.t, count: Math.round(b.count * share) })),
  };
}

/** Most burst particles alive together, for bursts in order of time. */
function densest(bursts: readonly { t: number; count: number }[], life: number): number {
  let most = 0;
  for (const [i, b] of bursts.entries()) {
    let sum = 0;
    for (let j = i; j >= 0; j--) {
      const earlier = bursts[j] as { t: number; count: number };
      if (earlier.t < b.t - life) break;
      sum += earlier.count;
    }
    most = Math.max(most, sum);
  }
  return most;
}

/** The area under the rate, and the time at which an area is reached. */
function flowOf(rate: Animated<number>, begin: number) {
  const at = (s: number) => Math.max(0, numberAt(rate, begin + s));
  const length = (rate.keys?.at(-1)?.t ?? begin) - begin;
  if (length <= 0) {
    const r = at(0);
    return {
      peak: r,
      area: (s: number) => Math.max(0, s) * r,
      when: (area: number) => (r > 0 ? area / r : Number.POSITIVE_INFINITY),
    };
  }
  const steps = Math.min(MAX_STEPS, Math.max(1, Math.ceil(length / STEP)));
  const step = length / steps;
  const sums = new Float64Array(steps + 1);
  const sum = (i: number) => sums[i] as number;
  const after = at(length);
  let peak = after;
  for (let i = 0; i < steps; i++) {
    const r = at((i + 0.5) * step);
    peak = Math.max(peak, r);
    sums[i + 1] = sum(i) + r * step;
  }
  return {
    peak,
    area(s: number) {
      if (s <= 0) return 0;
      if (s >= length) return sum(steps) + (s - length) * after;
      const i = Math.min(steps - 1, Math.floor(s / step));
      return sum(i) + (sum(i + 1) - sum(i)) * (s / step - i);
    },
    when(area: number) {
      if (area > sum(steps) + 1e-6) {
        return after > 0 ? length + (area - sum(steps)) / after : Number.POSITIVE_INFINITY;
      }
      let lo = 0;
      let hi = steps;
      while (hi - lo > 1) {
        const middle = (lo + hi) >> 1;
        if (sum(middle) < area) lo = middle;
        else hi = middle;
      }
      const rise = sum(hi) - sum(lo);
      return (lo + (rise > 0 ? (area - sum(lo)) / rise : 1)) * step;
    },
  };
}
