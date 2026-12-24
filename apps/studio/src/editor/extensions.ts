/**
 * Mount points for features built outside the editing core (export dialog, motion and quality
 * panels, vector editing). Register by adding to these lists; empty lists render nothing.
 */
import type { RuneNode } from "@rune/document";
import { History, LibraryBig, type LucideIcon, ShieldCheck, Wand2 } from "lucide-react";
import { type ComponentType, createElement, type LazyExoticComponent, lazy, Suspense } from "react";
import { Openers } from "../create/Openers.tsx";
import { RecipeSection } from "../create/RecipeSection.tsx";
import { ExportButton } from "./export/ExportButton.tsx";
import { QualityBadge } from "./quality/QualityBadge.tsx";
import { AssetActions } from "./vector/AssetActions.tsx";

// Only small triggers are imported directly; everything behind them loads on first use.
const CreatePanel = lazy(() => import("../create/CreatePanel.tsx"));
const FindPanel = lazy(() => import("../stock/FindPanel.tsx"));
const HistoryPanel = lazy(() => import("./history/HistoryPanel.tsx"));
const Matches = lazy(() => import("./generate/Matches.tsx"));
const MotionSection = lazy(() => import("./motion/MotionSection.tsx"));
const PictureSection = lazy(() => import("./picture/PictureSection.tsx"));
const QualityPanel = lazy(() => import("./quality/QualityPanel.tsx"));
const ShapeSection = lazy(() => import("./vector/ShapeSection.tsx"));
const PatternSection = lazy(() => import("./vector/PatternSection.tsx"));
const VectorEditor = lazy(() => import("./vector/VectorEditor.tsx"));

/** A lazy component with its own placeholder, so the editor around it never suspends. */
function lazily<P extends object>(
  Component: LazyExoticComponent<ComponentType<P>>,
): ComponentType<P> {
  return (props: P) =>
    createElement(
      Suspense,
      { fallback: createElement("p", { className: "hint" }, "Loading…") },
      createElement(Component as unknown as ComponentType<P>, props),
    );
}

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
  panels: {
    id: string;
    title: string;
    /** With an icon, the title becomes its tooltip and accessible name. */
    icon?: LucideIcon;
    Component: ComponentType<{ onClose: () => void }>;
    /** Shown inside the panel's top bar button, e.g. a count. */
    badge?: ComponentType | undefined;
    /** Draws its own dialog over the whole window instead of a drawer. */
    full?: boolean;
  }[];
  /** Controls above the asset list (Import SVG, shapes and icons…), with their own dialogs. */
  assets: { id: string; Component: ComponentType }[];
  /**
   * Replaces the canvas while a vector asset is being edited. Registering it turns on the entry
   * points: double-click a vector or icon, "Edit shape" in the inspector, the asset and context
   * menus. From code: `store.getState().editVector(assetId)`.
   */
  vectorEditor?: ComponentType<{ assetId: string; onDone: () => void }> | undefined;
}

/** Shown while several elements are selected. */
export const SeveralPattern = lazily(PatternSection);

const applies = (node: RuneNode) => node.type !== "root";

export const editorExtensions: EditorExtensions = {
  topBar: [{ id: "export", Component: ExportButton }],
  inspector: [
    {
      id: "picture",
      applies: (node) => node.type === "image" && Boolean(node.props.assetId),
      Component: lazily(PictureSection),
    },
    {
      id: "shape",
      applies: (node) =>
        (node.type === "vector" || node.type === "icon") && Boolean(node.props.assetId),
      Component: lazily(ShapeSection),
    },
    {
      id: "recipe",
      applies: (node) => Boolean((node.props as { assetId?: string | null }).assetId),
      Component: RecipeSection,
    },
    { id: "motion", applies, Component: lazily(MotionSection) },
  ],
  panels: [
    { id: "create", title: "Create", icon: Wand2, full: true, Component: lazily(CreatePanel) },
    { id: "find", title: "Find", icon: LibraryBig, full: true, Component: lazily(FindPanel) },
    { id: "history", title: "History", icon: History, Component: lazily(HistoryPanel) },
    {
      id: "quality",
      title: "Quality",
      icon: ShieldCheck,
      Component: lazily(QualityPanel),
      badge: QualityBadge,
    },
  ],
  assets: [
    { id: "vector", Component: AssetActions },
    { id: "material", Component: Openers },
    { id: "matches", Component: lazily(Matches) },
  ],
  vectorEditor: lazily(VectorEditor),
};
