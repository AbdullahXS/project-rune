/**
 * Mount points for features built outside the editing core (export dialog, motion and quality
 * panels, vector editing). Register by adding to these lists; empty lists render nothing.
 */
import type { RuneNode } from "@rune/document";
import {
  BookOpen,
  ChartColumn,
  Code,
  Gamepad2,
  History,
  LibraryBig,
  Package,
  ShieldCheck,
  Sparkles,
  Wand2,
} from "lucide-react";
import { type ComponentType, createElement, type LazyExoticComponent, lazy, Suspense } from "react";
import { Openers } from "../create/Openers.tsx";
import { RecipeSection } from "../create/RecipeSection.tsx";
import { entriesOf } from "../entries/index.ts";
import type { EntryInspector, EntryPanel } from "../entries/types.ts";
import { SpeechAction } from "../local-ai/SpeechAction.tsx";
import { StudioSection } from "../studios/StudioSection.tsx";
import { DraftingActions } from "./drafting/DraftingActions.tsx";
import { VectorOrDrafting } from "./drafting/VectorOrDrafting.tsx";
import { ExportButton } from "./export/ExportButton.tsx";
import { QualityBadge } from "./quality/QualityBadge.tsx";
import { AssetActions } from "./vector/AssetActions.tsx";

// Only small triggers are imported directly; everything behind them loads on first use.
const AiPanel = lazy(() => import("../ai-online/AiPanel.tsx"));
const ChartPanel = lazy(() => import("../studios/chart/ChartPanel.tsx"));
const PackPanel = lazy(() => import("../studios/pack/PackPanel.tsx"));
const SpritesPanel = lazy(() => import("../studios/sprites/SpritesPanel.tsx"));
const CodePanel = lazy(() => import("./interface/CodePanel.tsx"));
const InstanceProperties = lazy(() => import("./interface/InstanceProperties.tsx"));
const InteractionsSection = lazy(() => import("./interface/InteractionsSection.tsx"));
const ModeChoice = lazy(() => import("./interface/ModeChoice.tsx"));
const PageSettingsPanel = lazy(() => import("./interface/PageSettings.tsx"));
const Several = lazy(() => import("./interface/Several.tsx"));
const VariantEditor = lazy(() => import("./interface/VariantEditor.tsx"));
const CreatePanel = lazy(() => import("../create/CreatePanel.tsx"));
const EditorialPanel = lazy(() => import("./editorial/EditorialPanel.tsx"));
const TableSection = lazy(() => import("./editorial/TableSection.tsx"));
const StorySection = lazy(() => import("./editorial/StorySection.tsx"));
const ContentsSection = lazy(() => import("./editorial/ContentsSection.tsx"));
const FormSection = lazy(() => import("../publish/FormSection.tsx"));
const PageSection = lazy(() => import("./editorial/PageSection.tsx"));
const FindPanel = lazy(() => import("../stock/FindPanel.tsx"));
const BendSection = lazy(() => import("./text/BendSection.tsx"));
const DraftingSection = lazy(() => import("./drafting/DraftingSection.tsx"));
const HistoryPanel = lazy(() => import("./history/HistoryPanel.tsx"));
const Matches = lazy(() => import("./generate/Matches.tsx"));
const MotionSection = lazy(() => import("./motion/MotionSection.tsx"));
const SeveralPictures = lazy(() => import("../local-ai/SeveralPictures.tsx"));
const PictureTools = lazy(() => import("../local-ai/PictureTools.tsx"));
const PictureSection = lazy(() => import("./picture/PictureSection.tsx"));
const FilmSection = lazy(() => import("./picture/FilmSection.tsx"));
const QualityPanel = lazy(() => import("./quality/QualityPanel.tsx"));
const ShapeSection = lazy(() => import("./vector/ShapeSection.tsx"));
const PatternSection = lazy(() => import("./vector/PatternSection.tsx"));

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

/** The same for sections that are often empty: no word flashes up in their place. */
function quietly<P extends object>(
  Component: LazyExoticComponent<ComponentType<P>>,
): ComponentType<P> {
  return (props: P) =>
    createElement(
      Suspense,
      { fallback: null },
      createElement(Component as unknown as ComponentType<P>, props),
    );
}

export interface EditorExtensions {
  /** Buttons at the right of the top bar, e.g. an export dialog trigger. */
  topBar: { id: string; Component: ComponentType }[];
  /** Extra sections under the style inspector, e.g. motion or quality. */
  inspector: EntryInspector[];
  /**
   * Page-level drawers (quality, …). Each gets a top bar button labelled `title`; Escape and the
   * close button dismiss it. Open one from code with `store.getState().openPanel(id)`.
   */
  panels: EntryPanel[];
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
export const SeveralCutouts = lazily(SeveralPictures);
export const SeveralSettings = quietly(Several);
/** On a page or frame, beside its name and size. */
export const PageSettings = quietly(PageSettingsPanel);
/** While a component is edited, also with nothing selected. */
export const ComponentSettings = quietly(VariantEditor);

/** Parent page, numbering and baseline grid of pages. */
export const PageLayout = lazily(PageSection);

const applies = (node: RuneNode) => node.type !== "root";

export const editorExtensions: EditorExtensions = {
  topBar: [{ id: "export", Component: ExportButton }],
  inspector: [
    {
      id: "variants",
      applies: () => true,
      Component: ComponentSettings as ComponentType<{ node: RuneNode }>,
    },
    {
      id: "properties",
      applies: (node) => node.type === "instance",
      Component: quietly(InstanceProperties),
    },
    {
      id: "table",
      // An empty frame may be a later box of a linked table.
      applies: (node) =>
        node.type === "frame" &&
        !node.props.form &&
        (Boolean(node.props.table) || node.children.length === 0),
      Component: lazily(TableSection),
    },
    {
      id: "contents",
      applies: (node) => node.type === "frame" && Boolean(node.props.contents),
      Component: lazily(ContentsSection),
    },
    {
      id: "form",
      applies: (node) => node.type === "frame" && Boolean(node.props.form),
      Component: lazily(FormSection),
    },
    {
      id: "story",
      applies: (node) =>
        node.type === "text" ||
        node.type === "heading" ||
        (node.type === "frame" &&
          !node.props.contents &&
          !node.props.form &&
          node.children.length === 0),
      Component: lazily(StorySection),
    },
    {
      id: "picture",
      applies: (node) => node.type === "image" && Boolean(node.props.assetId),
      Component: lazily(PictureSection),
    },
    {
      id: "film",
      applies: (node) => node.type === "image" && Boolean(node.props.assetId),
      Component: lazily(FilmSection),
    },
    {
      id: "local-ai",
      applies: (node) => node.type === "image" && Boolean(node.props.assetId),
      Component: lazily(PictureTools),
    },
    {
      id: "bent-text",
      applies: (node) => node.type === "vector" && Boolean(node.props.assetId),
      Component: lazily(BendSection),
    },
    {
      id: "shape",
      applies: (node) =>
        (node.type === "vector" || node.type === "icon") && Boolean(node.props.assetId),
      Component: lazily(ShapeSection),
    },
    {
      id: "drafting",
      applies: (node) => node.type === "vector" && Boolean(node.props.assetId),
      Component: lazily(DraftingSection),
    },
    {
      id: "recipe",
      applies: (node) => Boolean((node.props as { assetId?: string | null }).assetId),
      Component: RecipeSection,
    },
    {
      id: "studio",
      applies: (node) =>
        (node.type === "vector" || node.type === "image") && Boolean(node.props.assetId),
      Component: StudioSection,
    },
    { id: "interactions", applies, Component: quietly(InteractionsSection) },
    {
      id: "modes",
      applies: (node) => ["section", "frame", "instance"].includes(node.type),
      Component: quietly(ModeChoice),
    },
    { id: "motion", applies, Component: lazily(MotionSection) },
  ],
  panels: [
    { id: "create", title: "Create", icon: Wand2, full: true, Component: lazily(CreatePanel) },
    {
      id: "find",
      title: "Find",
      icon: LibraryBig,
      full: true,
      // A film takes material from Find; the other panels work on pages.
      film: true,
      Component: quietly(FindPanel),
    },
    { id: "chart", title: "Chart", icon: ChartColumn, full: true, Component: lazily(ChartPanel) },
    {
      id: "packaging",
      title: "Packaging",
      icon: Package,
      full: true,
      Component: lazily(PackPanel),
    },
    {
      id: "sprites",
      title: "Sprites",
      icon: Gamepad2,
      full: true,
      Component: lazily(SpritesPanel),
    },
    { id: "code", title: "Code", icon: Code, Component: lazily(CodePanel) },
    {
      id: "editorial",
      title: "Tables and data",
      icon: BookOpen,
      Component: lazily(EditorialPanel),
    },
    { id: "history", title: "History", icon: History, Component: lazily(HistoryPanel) },
    {
      id: "quality",
      title: "Quality",
      icon: ShieldCheck,
      Component: lazily(QualityPanel),
      badge: QualityBadge,
    },
    // Hidden and never loaded until the person switches online AI on.
    { id: "online-ai", title: "Online AI", icon: Sparkles, Component: lazily(AiPanel) },
  ],
  assets: [
    { id: "vector", Component: AssetActions },
    { id: "drafting", Component: DraftingActions },
    { id: "material", Component: Openers },
    { id: "matches", Component: lazily(Matches) },
    { id: "speech", Component: SpeechAction },
  ],
  vectorEditor: VectorOrDrafting,
};

/** The panels above and those of the entry files, as far as they are offered. */
export const allPanels = (): EntryPanel[] =>
  [...editorExtensions.panels, ...entriesOf("panels")].filter((p) => p.shown?.() ?? true);

/** The sections above and those of the entry files. */
export const allInspector = (): EntryInspector[] => [
  ...editorExtensions.inspector,
  ...entriesOf("inspector"),
];
