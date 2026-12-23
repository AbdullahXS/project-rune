/** How many renders a frame needs, and which of them belong to which moment of the shutter. */
import type { SceneFrame } from "@rune/motion";
import { STREAM, sample2 } from "./sequence.ts";

/** Enough for smooth edges when nothing else is being sampled. */
const EDGES = 8;
/** Contact shading needs this many directions to be more than a few hard shadows. */
export const CONTACT_FROM = 8;

export function renderCount(frame: SceneFrame, requested: number, moving: boolean): number {
  const count = Math.max(1, Math.round(requested));
  const softLight = frame.lights.some(
    (l) => l.castShadow && (l.light === "area" || l.softness > 0),
  );
  const contact = frame.environment.intensity > 0 && frame.environment.source.kind !== "none";
  const frosted = Object.values(frame.materials).some(
    (m) => m.transmission > 0 && m.roughness >= 0.05,
  );
  const needed =
    moving ||
    softLight ||
    frosted ||
    (frame.haze?.density ?? 0) > 0 ||
    (frame.camera.blur !== undefined && count > 1) ||
    (frame.solids.length > 0 && (contact || frame.ground !== undefined));
  return needed ? count : Math.min(count, EDGES);
}

/** The renders of each moment; every render appears once. */
export function byMoment(count: number, moments: number): number[][] {
  const out: number[][] = Array.from({ length: moments }, () => []);
  for (let i = 0; i < count; i++) {
    out[Math.floor(sample2(i, STREAM.shutter)[0] * moments)]?.push(i);
  }
  return out;
}

/** Whether two evaluated moments show the same, without writing either of them out. */
export function alike(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) =>
    alike((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}
