import type { VectorAsset } from "@rune/document";
import {
  type ElementNode,
  sizedShape,
  type VectorSvgOptions,
  vectorToElement,
} from "@rune/graphics";
import { createElement, memo, type ReactNode, useId, useMemo } from "react";

const camel = (name: string) => name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

function propsOf(attrs: ElementNode["attrs"]): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || name === "xmlns") continue;
    if (name === "style") {
      props.style = Object.fromEntries(
        String(value)
          .split(";")
          .filter(Boolean)
          .map((part) => {
            const at = part.indexOf(":");
            return [camel(part.slice(0, at).trim()), part.slice(at + 1).trim()];
          }),
      );
    } else if (name === "class") props.className = value;
    else props[/^(data|aria)-/.test(name) ? name : camel(name)] = value;
  }
  return props;
}

/** An element tree as React elements. Nothing is ever parsed from markup. */
export function treeToReact(node: ElementNode | string, key: number | string = 0): ReactNode {
  if (typeof node === "string") return node;
  return createElement(
    node.tag,
    { key, ...propsOf(node.attrs) },
    ...node.children.map(treeToReact),
  );
}

/** The drawing's own elements, without the frame around them. */
export function VectorContent({
  asset,
  ...options
}: { asset: VectorAsset } & Omit<VectorSvgOptions, "idPrefix">) {
  const prefix = `rg-${useId().replace(/\W/g, "")}-`;
  return vectorToElement(asset, { ...options, idPrefix: prefix }).children.map(treeToReact);
}

/** Inline SVG from the same tree the exports write, so that both show the same. */
export const VectorSvg = memo(function VectorSvg({
  asset: stored,
  width,
  height,
}: {
  asset: VectorAsset;
  /** Of the element, where its style states them. */
  width?: unknown;
  height?: unknown;
}) {
  const asset = useMemo(() => sizedShape(stored, width, height), [stored, width, height]);
  // Every copy on the page needs its own gradient ids.
  const prefix = `rg-${useId().replace(/\W/g, "")}-`;
  return useMemo(() => {
    const svg = vectorToElement(asset, { idPrefix: prefix });
    return createElement(
      "svg",
      {
        ...propsOf(svg.attrs),
        width: "100%",
        height: "100%",
        style: { display: "block" },
        "aria-hidden": true,
        focusable: "false",
      },
      ...svg.children.map(treeToReact),
    );
  }, [asset, prefix]);
});
