import type { Composition, Layer, TransitionIn, TransitionOut } from "@rune/document";
import { ease } from "./easing.ts";

/** One transition: the clips it joins and the time it takes. A missing side is nothing at all. */
export interface TransitionSpan {
  /** The layer that carries the settings. */
  owner: Layer;
  from: Layer | null;
  to: Layer | null;
  settings: TransitionIn | TransitionOut;
  start: number;
  end: number;
}

const canChange = (l: Layer) => l.type !== "adjustment" && l.type !== "null";

/** The clip a transition comes out of, while the two still touch. */
export function transitionFrom(comp: Composition, layer: Layer): Layer | null {
  const from = comp.layers[layer.transitionIn?.from ?? ""];
  if (!from || from.id === layer.id || !canChange(from)) return null;
  if ((from.type === "audio") !== (layer.type === "audio")) return null;
  return Math.abs(from.end - layer.start) < 0.5 / comp.fps ? from : null;
}

/**
 * All transitions of a composition. Two on one clip never overlap: each keeps to its half. Without
 * that a short clip would have to be in two transitions at once.
 */
export function transitionSpans(comp: Composition): TransitionSpan[] {
  const left = new Map<string, Layer>();
  for (const id of comp.layerOrder) {
    const layer = comp.layers[id];
    const from = layer?.transitionIn && canChange(layer) ? transitionFrom(comp, layer) : null;
    // A clip can only leave into one other.
    if (layer && from && !left.has(from.id)) left.set(from.id, layer);
  }
  const out: TransitionSpan[] = [];
  const firstHalf = (l: Layer) => (l.start + l.end) / 2;
  for (const id of comp.layerOrder) {
    const layer = comp.layers[id];
    if (!layer || !canChange(layer)) continue;
    const leaves = left.has(id) || layer.transitionOut !== undefined;
    const arrive = layer.transitionIn;
    if (arrive) {
      const given = transitionFrom(comp, layer);
      const from = given && left.get(given.id) === layer ? given : null;
      const cut = layer.start;
      const before = !from
        ? 0
        : arrive.align === "start"
          ? 0
          : arrive.align === "end"
            ? arrive.duration
            : arrive.duration / 2;
      const latest = leaves ? firstHalf(layer) : layer.end;
      const earliest = from?.transitionIn ? firstHalf(from) : (from?.start ?? cut);
      const start = Math.max(earliest, cut - before);
      const end = Math.min(latest, cut + arrive.duration - before);
      if (end > start) out.push({ owner: layer, from, to: layer, settings: arrive, start, end });
    }
    const leave = layer.transitionOut;
    if (leave && !left.has(id)) {
      const start = Math.max(arrive ? firstHalf(layer) : layer.start, layer.end - leave.duration);
      if (layer.end > start) {
        out.push({ owner: layer, from: layer, to: null, settings: leave, start, end: layer.end });
      }
    }
  }
  return out;
}

/** 0 at the start and 1 at the end, along the transition's curve. */
export function transitionProgress({ start, end, settings }: TransitionSpan, t: number): number {
  const x = Math.min(1, Math.max(0, (t - start) / (end - start)));
  const { ease: curve } = settings;
  return curve ? ease(curve.out, curve.in, x) : x;
}
