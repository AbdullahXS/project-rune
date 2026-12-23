import type { Composition, IdFactory, Layer, RuneDocument, Vec2 } from "@rune/document";
import { createId } from "@rune/document";
import { numberAt, snapToFrame, vecAt } from "@rune/motion";
import type { Box } from "../geometry.ts";
import type { PresetKind } from "./types.ts";

/** What a preset adapts to: the layer's length, frame rate and size, and the playhead. */
export interface Target {
  doc: RuneDocument;
  comp: Composition;
  layer: Layer;
  /** The playhead. */
  time: number;
  /** The layer's own rectangle in its own pixels. */
  box: Box;
  ids?: IdFactory;
  /** The frame distances are sized for, when it is not `comp`, as in a cropped preview. */
  frame?: { width: number; height: number };
}

export const idsOf = (t: Pick<Target, "ids">) => t.ids ?? createId;

/** Distances in presets are written for 1080 px on the short side. */
export const pixelScale = (comp: Pick<Composition, "width" | "height">) =>
  Math.min(comp.width, comp.height) / 1080;

export const fontSize = (layer: Layer, time: number) =>
  layer.type === "text" ? numberAt(layer.props.size, time) : 0;

/** The layer's width and height as they appear in the frame. */
export function shownSize(t: Target): Vec2 {
  const s = vecAt(t.layer.transform.scale, t.time);
  return [Math.max(1, t.box.width * Math.abs(s[0])), Math.max(1, t.box.height * Math.abs(s[1]))];
}

export function unitCount(text: string, unit: "letter" | "word" | "line"): number {
  if (unit === "line") return Math.max(1, text.split("\n").filter((l) => l.trim()).length);
  if (unit === "word") return Math.max(1, text.match(/\S+/gu)?.length ?? 0);
  const segments = new Intl.Segmenter().segment(text.replace(/\s+/gu, ""));
  return Math.max(1, [...segments].length);
}

/** Where a preset's motion lies in time, on the frame grid. */
export interface Span {
  start: number;
  /** Whole frames from start to the end of the motion; 0 when the layer has only one frame. */
  frames: number;
  fps: number;
  /** The last moment the layer is on screen. */
  last: number;
}

export const spanEnd = (s: Span) => snapToFrame(s.start + s.frames / s.fps, s.fps);

export function placeSpan(t: Target, kind: PresetKind, duration: number): Span {
  const { fps } = t.comp;
  const snap = (v: number) => snapToFrame(v, fps);
  const first = snap(t.layer.start);
  const last = Math.max(first, snap(t.layer.end - 1 / fps));
  const at = snap(t.time);
  const inside = at >= first && at <= last;
  const late = inside && at > (first + last) / 2;
  const frames = (seconds: number) => Math.max(0, Math.round(seconds * fps));
  if (kind === "text-out" || kind === "layer-out") {
    // From the playhead in the second half of the layer, otherwise right at its end.
    const n = frames(Math.min(duration, late ? last - at : last - first));
    return { start: late ? at : snap(last - n / fps), frames: n, fps, last };
  }
  const start = inside && !late && at < last ? at : first;
  return { start, frames: frames(Math.min(duration, last - start)), fps, last };
}
