/** Formatted text on the canvas: the compiler's markup as React elements. */
import {
  contentOfText,
  cssColor,
  type Inherited,
  type RenderElement,
  resolveDirection,
  textChildren,
  textClass,
  textTag,
  tokenOf,
} from "@rune/compiler";
import type { RuneNode } from "@rune/document";
import { type CSSProperties, createElement, type ReactNode, useRef } from "react";

type TextNode = Extract<RuneNode, { type: "text" | "heading" }>;

/** Declarations the compiler wrote, as a React style object. */
function styleObject(css: string): CSSProperties {
  return Object.fromEntries(
    css.split(";").map((decl) => {
      const colon = decl.indexOf(":");
      const name = decl.slice(0, colon).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
      return [name, decl.slice(colon + 1)];
    }),
  );
}

function toReact(el: RenderElement | string, key: number): ReactNode {
  if (typeof el === "string") return el;
  const { class: className, style, ...attrs } = el.attrs;
  return createElement(
    el.tag,
    {
      key,
      ...attrs,
      ...(className && { className }),
      ...(style && { style: styleObject(style) }),
    },
    ...el.children.map(toReact),
  );
}

export function richMarkup(node: TextNode, around?: Inherited) {
  const flows = resolveDirection(node, around);
  return textChildren(contentOfText(node), {
    color: cssColor,
    font: (value) => tokenOf(value, "font"),
    href: (href) => href,
    marks: true,
    ...(flows.detected && { paragraphs: flows.dir ?? "ltr" }),
  });
}

/** Nodes whose words are being edited: their children belong to the edit until it ends. */
export const editing = new Set<string>();

/** Mirrors the compiler's renderer. Plain text stays one text node. */
export function RichText({
  node,
  attrs,
  around,
}: {
  node: TextNode;
  attrs: Record<string, string>;
  /** The writing direction the elements around it hand down. */
  around?: Inherited;
}): ReactNode {
  const extra = textClass(node);
  const drawn = useRef<ReactNode[]>([]);
  if (!editing.has(node.id)) drawn.current = richMarkup(node, around).map(toReact);
  const dir = resolveDirection(node, around).dir;
  return createElement(
    textTag(node),
    {
      ...(dir && { dir }),
      ...attrs,
      ...(extra && { className: `${attrs.className ?? ""} ${extra}`.trim() }),
    },
    ...drawn.current,
  );
}
