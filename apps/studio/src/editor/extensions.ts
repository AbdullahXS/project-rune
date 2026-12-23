/**
 * Mount points for features built outside the editing core (export dialog, motion and quality
 * panels, vector editing). Register by adding to these lists; empty lists render nothing.
 */
import type { RuneNode } from "@rune/document";
import type { ComponentType } from "react";

export interface EditorExtensions {
  /** Buttons at the right of the top bar, e.g. an export dialog trigger. */
  topBar: { id: string; Component: ComponentType }[];
  /** Extra sections under the style inspector, e.g. motion or quality. */
  inspector: {
    id: string;
    applies(node: RuneNode): boolean;
    Component: ComponentType<{ node: RuneNode }>;
  }[];
  /** Replaces the canvas while a vector asset is being edited. */
  vectorEditor?: ComponentType<{ assetId: string; onDone: () => void }> | undefined;
}

export const editorExtensions: EditorExtensions = { topBar: [], inspector: [] };
