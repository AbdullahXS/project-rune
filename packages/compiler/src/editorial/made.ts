import type { RuneNode } from "@rune/document";
import type { Band, ScreenSize } from "./around.ts";
import type { SetLine } from "./paragraph.ts";

/**
 * What composing adds to an element: how it is written in HTML, and whether it exists only in the
 * composed document (a table's cell, a parent page's logo on a page that follows it).
 */
export interface Made {
  generated?: true;
  tag?: string;
  classes?: readonly string[];
  attrs?: Readonly<Record<string, string>>;
  /** Lines a text was set in, as offsets into it. They are never broken again. */
  lines?: readonly SetLine[];
  /**
   * Screen sizes at which the text runs around something and its lines are the browser's: what is
   * held free on each height. Lines set above are let go there. Nothing in the list: nothing is in
   * the way at this size, but the text or its pictures lie otherwise than on a large screen.
   */
  around?: Readonly<Partial<Record<ScreenSize, readonly Band[]>>>;
  /** Sizes that composing worked out and that hold on a large screen only. */
  fixed?: readonly ("width" | "height")[];
  /** Class shared with every element that looks the same, instead of one per element. */
  look?: string;
}

export const madeOf = (node: RuneNode): Made | undefined => (node as { made?: Made }).made;

export const withMade = <T extends RuneNode>(node: T, made: Made): T => ({
  ...node,
  made: { ...madeOf(node), ...made },
});

export const isGenerated = (node: RuneNode | undefined): boolean =>
  node !== undefined && madeOf(node)?.generated === true;

export const nodeClass = (id: string): string => `r-${id}`;
/** The class that carries the element's own style. */
export const classOf = (node: RuneNode): string => madeOf(node)?.look ?? nodeClass(node.id);

/** Rules that go with those classes. The canvas needs them before there is such an element. */
export const EDITORIAL_PRELUDE = [
  "table{width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed}",
  "th,td{text-align:inherit;font-weight:inherit;vertical-align:top;overflow-wrap:break-word}",
  "caption{text-align:start;padding-bottom:.5em}",
  ".rvm{vertical-align:middle}.rvb{vertical-align:bottom}",
  // Lines set by the typesetter. The hyphen is drawn, not written, so copied words stay whole.
  '.rln{display:block;white-space:nowrap;break-inside:avoid}.rln-h::after{content:"-"}',
  ".rf{column-fill:auto;orphans:1;widows:1}.rf-i>.rli:first-child{list-style:none}",
  // On a baseline grid larger or raised words must not push their line apart.
  ".rg :not(.rl):not(.rli):not(.rln):not(br){line-height:0}",
];
