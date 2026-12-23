import type {
  RuneNode,
  StyleKey,
  StyleProps,
  StyleState,
  StyleTarget,
  VisualDNA,
} from "@rune/document";
import { createContext, useContext } from "react";
import type { EditorMode, Viewport } from "../../store/editor-store.ts";
import type { ValueState } from "./style-target.ts";

export interface StyleChange {
  set?: StyleProps;
  unset?: StyleKey[];
}

export interface StyleCtx {
  node: RuneNode;
  /** Every selected node; contains `node`. */
  nodes: readonly RuneNode[];
  dna: VisualDNA;
  target: StyleTarget;
  viewport: Viewport;
  mode: EditorMode;
  /** The state being edited, or null for the normal look. */
  state: StyleState | null;
  editState(state: StyleState | null): void;
  resolve(key: StyleKey): ValueState;
  /** The selected nodes do not agree on this property. */
  mixed(key: StyleKey): boolean;
  /** The value the element has on the canvas, as its field writes it; "Mixed" when they differ. */
  effective(key: StyleKey): string | undefined;
  /** Dispatches `node.updateStyle`; returns an error message or null. */
  apply(change: StyleChange, label: string, group: string): string | null;
}

export const StyleContext = createContext<StyleCtx | null>(null);

export function useStyleCtx(): StyleCtx {
  const c = useContext(StyleContext);
  if (!c) throw new Error("StyleContext is missing");
  return c;
}
