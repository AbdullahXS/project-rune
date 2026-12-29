/**
 * Elements that exist only in the composed document: a table's rows, a parent page's elements, a
 * footnote. They are drawn as one piece from the compiler's own markup, with one stylesheet.
 */
import {
  classOf,
  compileNodeCss,
  compose,
  modeDeclarations,
  renderNode,
  toHtml,
} from "@rune/compiler";
import { instanceComponents, type RuneDocument, type RuneNode } from "@rune/document";
import { createElement, useContext, useLayoutEffect, useMemo } from "react";
import { shownDoc } from "../../store/editor-store.ts";
import { CanvasEnvContext } from "../canvas/env.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { useShown } from "./shown.ts";

function parts(doc: RuneDocument, id: string): RuneNode[] {
  const out: RuneNode[] = [];
  const seen = new Set<string>();
  const visit = (nodeId: string) => {
    const node = doc.nodes[nodeId];
    if (!node || seen.has(nodeId)) return;
    seen.add(nodeId);
    if (node.type === "instance") {
      for (const componentId of instanceComponents(node)) {
        const component = doc.components?.[componentId];
        if (component) visit(component.rootId);
      }
    }
    out.push(node);
    for (const child of node.children) visit(child);
  };
  visit(id);
  return out;
}

export function MadeView({ id }: { id: string }) {
  const env = useContext(CanvasEnvContext)!;
  const store = useEditorStore();
  // Rebuilt only when one of its elements is another one than before.
  const nodes = useShown(({ doc }) => partsOf(doc, id));
  // What variables say and what modes change is not part of the elements.
  const variables = useEditor((s) => s.doc.variables);
  const dna = useEditor((s) => s.doc.dna);
  const groups = useEditor((s) => s.doc.modeGroups);
  // biome-ignore lint/correctness/useExhaustiveDependencies: these stand for the parts of the document used
  const { html, tag, attrs, css } = useMemo(() => {
    const { doc } = compose(shownDoc(store.getState()));
    const el = renderNode(doc, id, {
      mode: "canvas",
      runeIds: false,
      anchors: false,
      assetUrl: (a) => env.urls.get(a),
    });
    const seen = new Set<string>();
    const rules = nodes.flatMap((node) => {
      const look = classOf(node);
      if (seen.has(look)) return [];
      seen.add(look);
      // Hidden elements are not drawn, and an instance may show one again.
      const { hidden: _hidden, ...shown } = node;
      return compileNodeCss(shown as RuneNode, {
        modes: (n) => modeDeclarations(doc, n),
        breakpoints: doc.settings.breakpoints,
        assetUrl: (a) => env.urls.get(a),
        node: (n) => doc.nodes[n],
        assetSize: (a) => {
          const asset = doc.assets[a];
          return asset?.kind === "image" ? asset.storage : undefined;
        },
      });
    });
    return {
      html: el ? toHtml(el.children as Parameters<typeof toHtml>[0]) : "",
      tag: el?.tag ?? null,
      attrs: el?.attrs ?? {},
      css: rules.join("\n"),
    };
  }, [nodes, id, env.urls, store, variables, dna, groups]);
  useLayoutEffect(() => env.styles.acquire(id), [env.styles, id]);
  useLayoutEffect(() => env.styles.set(id, css), [env.styles, id, css]);
  if (!tag) return null;
  const { class: className, style: _style, colspan: _c, rowspan: _r, ...rest } = attrs;
  return createElement(tag, {
    ...rest,
    className,
    "data-rune-part": id,
    // Written by the compiler's serialiser, which escapes every value.
    dangerouslySetInnerHTML: { __html: html },
  });
}

const known = new Map<string, RuneNode[]>();
function partsOf(doc: RuneDocument, id: string): RuneNode[] {
  const next = parts(doc, id);
  const old = known.get(id);
  if (old && old.length === next.length && old.every((node, i) => node === next[i])) return old;
  if (known.size > 2000) known.clear();
  known.set(id, next);
  return next;
}
