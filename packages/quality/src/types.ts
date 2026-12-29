import type { Operation } from "@rune/document";

export type Severity = "error" | "warning" | "info";

export interface Finding {
  /** Stable across runs while the problem persists. */
  id: string;
  rule: RuleId;
  severity: Severity;
  nodeId?: string | undefined;
  pageId?: string | undefined;
  message: string;
  /** Safe automatic repair, as ordinary document operations (commit with actor "user"). */
  fix?: Operation[] | undefined;
}

export const RULES = [
  "contrast",
  "image-alt",
  "empty-image",
  "missing-h1",
  "multiple-h1",
  "heading-order",
  "empty-content",
  "icon-button-name",
  "placeholder-link",
  "broken-link",
  "dead-end",
  "page-title",
  "duplicate-title",
  "page-description",
  "image-weight",
  "image-dimensions",
  "overflow",
  "small-text",
  "tap-target",
  "broken-reference",
  "raw-color",
  "raw-spacing",
  "motion-conflict",
] as const;
export type RuleId = (typeof RULES)[number];

export type Viewport = "desktop" | "tablet" | "mobile";

export interface LayoutBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the canvas measured at one viewport. */
export interface LayoutInput {
  viewport: Viewport;
  /** The page these boxes belong to; left out, they apply to every page checked. */
  pageId?: string | undefined;
  /** Rendered boxes by node id. */
  boxes?: Readonly<Record<string, LayoutBox>> | undefined;
  /** Nodes that spill past the page width. */
  overflow?: readonly string[] | undefined;
}

export interface AnalyzeOptions {
  layout?: LayoutInput | readonly LayoutInput[] | undefined;
  /** Default: every page. */
  pageIds?: readonly string[] | undefined;
}
