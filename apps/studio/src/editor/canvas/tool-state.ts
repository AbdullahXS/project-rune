/** What the tools remember between uses. View state: nothing here is part of the project. */
import type { RuneDocument } from "@rune/document";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { Tool } from "../../store/editor-store.ts";
import type { Paint, ShapeLook } from "./live-shape.ts";

export interface ToolState {
  /** Null: the design system's accent. */
  fill: Paint | null;
  stroke: Paint | null;
  strokeWidth: number;
  /** Lines and arrows. */
  lineWidth: number;
  radius: number;
  sides: number;
  points: number;
  /** Inner radius of a star, in percent. */
  inner: number;
  pencilWidth: number;
  /** 0 follows the hand exactly, 100 keeps only the sweep of it. */
  smoothing: number;
  /** Null: the body style of the design system. */
  textSize: number | null;
  /** The tool each family's slot shows. */
  last: Partial<Record<string, Tool>>;
  repeat: Repeat | null;
  commands: boolean;
}
export interface Repeat {
  columns: number;
  rows: number;
  gap: number;
}

export const toolState = createStore<ToolState>(() => ({
  fill: null,
  stroke: null,
  strokeWidth: 0,
  lineWidth: 2,
  radius: 0,
  sides: 6,
  points: 5,
  inner: 45,
  pencilWidth: 3,
  smoothing: 40,
  textSize: null,
  last: {},
  repeat: null,
  commands: false,
}));
export const useToolState = <T>(select: (s: ToolState) => T): T => useStore(toolState, select);

const byRole = (doc: RuneDocument, role: string) =>
  Object.entries(doc.dna.color).find(([, c]) => c.role === role)?.[0];

export const accentPaint = (doc: RuneDocument): Paint => ({
  token: `color.${byRole(doc, "accent") ?? Object.keys(doc.dna.color)[0] ?? "accent"}`,
});
const inkPaint = (doc: RuneDocument): Paint => {
  const ink = byRole(doc, "text");
  return ink ? { token: `color.${ink}` } : accentPaint(doc);
};

/** A chosen token may be missing after another project was opened. */
const known = (doc: RuneDocument, paint: Paint | null): Paint | null =>
  paint && typeof paint === "object" && !doc.dna.color[paint.token.slice(6)] ? null : paint;

/** How the next shape is painted. */
export function lookOf(doc: RuneDocument, tool: string): ShapeLook {
  const s = toolState.getState();
  const line = tool === "line" || tool === "arrow" || tool === "pencil";
  return {
    fill: known(doc, s.fill) ?? accentPaint(doc),
    stroke: known(doc, s.stroke) ?? (line ? accentPaint(doc) : inkPaint(doc)),
    strokeWidth: tool === "pencil" ? s.pencilWidth : line ? s.lineWidth : s.strokeWidth,
  };
}

/** A paint as a colour the editor itself can draw. */
export function cssPaint(doc: RuneDocument, paint: unknown): string | undefined {
  if (typeof paint === "string") return paint;
  if (!paint || typeof paint !== "object" || !("token" in paint)) return undefined;
  const key = String((paint as { token: string }).token).replace(/^color\./, "");
  return doc.dna.color[key]?.value;
}
