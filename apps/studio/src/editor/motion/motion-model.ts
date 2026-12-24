/** Reading and writing a node's motion presets. */
import { compileMotion, motionPreview } from "@rune/compiler";
import type { MotionSpec, RuneDocument } from "@rune/document";

export type MotionKind = keyof MotionSpec;

export const PRESETS = {
  entrance: [
    ["fade", "Fade in"],
    ["rise", "Rise up"],
    ["drop", "Drop down"],
    ["slide-left", "Slide from the right"],
    ["slide-right", "Slide from the left"],
    ["scale", "Grow in"],
    ["blur", "Come into focus"],
  ],
  hover: [
    ["lift", "Lift"],
    ["grow", "Grow"],
    ["shrink", "Shrink"],
    ["glow", "Glow"],
    ["tilt", "Tilt"],
    ["brighten", "Brighten"],
  ],
  scroll: [
    ["reveal", "Reveal while scrolling"],
    ["parallax", "Parallax"],
    ["fade-through", "Fade at the edges"],
  ],
  loop: [
    ["float", "Float"],
    ["pulse", "Pulse"],
    ["spin", "Spin"],
    ["sway", "Sway"],
  ],
} as const satisfies Record<MotionKind, readonly (readonly [string, string])[]>;

export const KIND_LABEL: Record<MotionKind, string> = {
  entrance: "When it appears",
  hover: "When pointed at",
  scroll: "While scrolling",
  loop: "All the time",
};

export const EASINGS = [
  ["ease", "Gentle"],
  ["ease-in", "Speed up"],
  ["ease-out", "Slow down"],
  ["ease-in-out", "Speed up, then slow down"],
  ["linear", "Steady"],
] as const;

/**
 * The spec with one effect's fields changed. `preset: null` removes the effect; a field set to
 * `undefined` returns to the default. Returns `null` when no effect is left.
 */
export function withMotion(
  spec: MotionSpec | undefined,
  kind: MotionKind,
  patch: Record<string, unknown> & { preset?: string | null },
): MotionSpec | null {
  const next: Record<string, unknown> = { ...spec };
  if (patch.preset === null) {
    delete next[kind];
  } else {
    const effect: Record<string, unknown> = {
      ...(kind === "scroll" ? { intensity: 0.5 } : {}),
      ...(spec?.[kind] as object | undefined),
      ...patch,
    };
    for (const [key, value] of Object.entries(effect)) if (value === undefined) delete effect[key];
    if (!effect.preset) return (spec ?? null) as MotionSpec | null;
    next[kind] = effect;
  }
  return Object.keys(next).length > 0 ? (next as MotionSpec) : null;
}

/** Rules that show one effect at once: nothing waits for the pointer or for scrolling. */
export function playCss(doc: RuneDocument, nodeId: string, spec: MotionSpec): string {
  const node = doc.nodes[nodeId];
  if (!node) return "";
  const { stagger: _, delay: __, ...entrance } = spec.entrance ?? { preset: "fade" };
  const motion = { ...spec, ...(spec.entrance && { entrance }) } as MotionSpec;
  const now = { ...doc, nodes: { ...doc.nodes, [nodeId]: { ...node, motion } } } as RuneDocument;
  if (spec.entrance) return motionPreview(now, [nodeId]).css;
  return compileMotion(now, [nodeId], { mode: "export" })
    .css.replace("@media screen and ", "@media ")
    .replaceAll(":hover", "");
}

/** True when the preview button has something to play. */
export function canPreview(doc: RuneDocument, nodeId: string): boolean {
  const motion = doc.nodes[nodeId]?.motion;
  return Boolean(motion?.entrance || motion?.scroll?.preset === "reveal");
}
