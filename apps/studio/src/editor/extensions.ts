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
  /**
   * Page-level drawers (quality, …). Each gets a top bar button labelled `title`; Escape and the
   * close button dismiss it. Open one from code with `store.getState().openPanel(id)`.
   */
  panels: { id: string; title: string; Component: ComponentType<{ onClose: () => void }> }[];
  /** Controls above the asset list (Import SVG, shapes and icons…), with their own dialogs. */
  assets: { id: string; Component: ComponentType }[];
  /**
   * Replaces the canvas while a vector asset is being edited. Registering it turns on the entry
   * points: double-click a vector or icon, "Edit shape" in the inspector, the asset and context
   * menus. From code: `store.getState().editVector(assetId)`.
   */
  vectorEditor?: ComponentType<{ assetId: string; onDone: () => void }> | undefined;
}

export const editorExtensions: EditorExtensions = {
  topBar: [],
  inspector: [],
  panels: [],
  assets: [],
};
