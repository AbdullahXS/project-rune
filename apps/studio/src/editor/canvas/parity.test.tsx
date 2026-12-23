// @vitest-environment jsdom
import { type RenderElement, renderPage } from "@rune/compiler";
import {
  commit,
  createDocument,
  type RuneDocument,
  type RuneNode,
  sequentialIds,
} from "@rune/document";
import { createFromTemplate, TEMPLATES } from "@rune/patterns";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { EditorStoreContext } from "../store-context.tsx";
import { RichText } from "../text/rich-view.tsx";
import { CanvasEnvContext } from "./env.ts";
import { shapeAsset } from "./live-shape.ts";
import { NodeView } from "./NodeView.tsx";
import { NodeStyles } from "./node-styles.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Shape {
  tag: string;
  classes: string;
  id: string | null;
  part: string | null;
  children: (Shape | string)[];
}

const ofTree = (el: RenderElement | string): Shape | string =>
  typeof el === "string"
    ? el
    : {
        tag: el.tag,
        classes: (el.attrs.class ?? "").split(" ").filter(Boolean).sort().join(" "),
        id: el.attrs["data-rune-id"] ?? null,
        part: el.attrs["data-rune-part"] ?? null,
        children: el.children.map(ofTree),
      };

const ofDom = (node: ChildNode): Shape | string => {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  const el = node as Element;
  return {
    tag: el.localName,
    classes: (el.getAttribute("class") ?? "").split(" ").filter(Boolean).sort().join(" "),
    id: el.getAttribute("data-rune-id"),
    part: el.getAttribute("data-rune-part"),
    children: [...el.childNodes].map(ofDom),
  };
};

/** Both renderers, for every page of the document. */
function compare(doc: RuneDocument, urls = new Map<string, string>()) {
  const store = createEditorStore({ doc, save: async () => {}, mode: "advanced" });
  for (const pageId of doc.pageOrder) {
    const page = doc.pages[pageId]!;
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() =>
      root.render(
        <EditorStoreContext.Provider value={store}>
          <CanvasEnvContext.Provider value={{ urls, styles: new NodeStyles(document) }}>
            {doc.nodes[page.rootId]!.children.map((id) => (
              <NodeView key={id} id={id} />
            ))}
          </CanvasEnvContext.Provider>
        </EditorStoreContext.Provider>,
      ),
    );
    const expected = renderPage(doc, pageId, {
      mode: "canvas",
      assetUrl: (id) => urls.get(id),
    }).children.map(ofTree);
    expect([...host.childNodes].map(ofDom), page.name).toEqual(expected);
    act(() => root.unmount());
  }
  store.dispose();
}

describe("canvas markup matches the compiler's renderer", () => {
  it.each(TEMPLATES.map((t) => t.id))("template %s", (id) => {
    compare(createFromTemplate(id, { name: id }));
  });

  it("components with overrides, vectors, icons and images", () => {
    const ids = sequentialIds();
    let doc = createDocument({ name: "T", ids });
    const rootId = doc.pages[doc.pageOrder[0]!]!.rootId;
    const apply = (...ops: { type: string; params: unknown }[]) => {
      const r = commit(doc, ops, { actor: "user" });
      if (!r.ok) throw new Error(r.error.message);
      doc = r.doc;
    };
    const vector = shapeAsset({ kind: "rectangle", radius: 8 }, 100, 100, {
      fill: { token: `color.${Object.keys(doc.dna.color)[0]}` },
      stroke: "none",
      strokeWidth: 0,
    });
    const image = {
      id: "a_image00001",
      kind: "image" as const,
      name: "Photo",
      origin: "upload" as const,
      storage: {
        key: `local/${"a".repeat(64)}`,
        mime: "image/png",
        width: 4,
        height: 3,
        bytes: 10,
        sha256: "a".repeat(64),
      },
    };
    const insert = (id: string, parentId: string, node: object) => ({
      type: "node.insert",
      params: { parentId, node: { id, ...node } },
    });
    apply(
      { type: "asset.add", params: { asset: vector } },
      { type: "asset.add", params: { asset: image } },
      insert("n_section01", rootId, { type: "section" }),
      insert("n_card0001", "n_section01", { type: "frame" }),
      insert("n_title001", "n_card0001", { type: "heading", props: { text: "Card", level: 2 } }),
      insert("n_shot0001", "n_card0001", { type: "image", props: { assetId: image.id } }),
      insert("n_empty001", "n_section01", { type: "image", props: { assetId: null } }),
      insert("n_vector01", "n_section01", { type: "vector", props: { assetId: vector.id } }),
      insert("n_icon0001", "n_section01", { type: "icon", props: { assetId: null } }),
      insert("n_rule0001", "n_section01", { type: "divider" }),
    );
    apply({
      type: "component.create",
      params: {
        nodeId: "n_card0001",
        componentId: "c_card0001",
        instanceId: "n_one00001",
        name: "Card",
      },
    });
    apply(
      insert("n_two00001", "n_section01", {
        type: "instance",
        props: { componentId: "c_card0001", overrides: { n_title001: { text: "Other" } } },
      }),
    );
    compare(doc, new Map([[image.id, "blob:photo"]]));
  });

  it("formatted ranges, typed lines and lists", () => {
    const ids = sequentialIds();
    const base = createDocument({ name: "T", ids });
    const parentId = base.pages[base.pageOrder[0]!]!.rootId;
    const color = { token: `color.${Object.keys(base.dna.color)[0]}` };
    const r = commit(
      base,
      [
        {
          type: "node.insert",
          params: {
            parentId,
            node: {
              type: "section",
              children: [
                {
                  id: "n_rich00001",
                  type: "heading",
                  props: {
                    level: 1,
                    text: "Hello big world",
                    runs: [
                      { start: 0, end: 5, weight: 700, italic: true },
                      { start: 6, end: 9, color, underline: true, scale: 1.5 },
                      { start: 10, end: 15, href: "/", highlight: "#ffff00" },
                    ],
                  },
                },
                {
                  type: "text",
                  props: { text: "One\n\nTwo", runs: [{ start: 0, end: 8, strike: true }] },
                },
                { type: "text", props: { text: "One\nTwo", list: "bullet" } },
              ],
            },
          },
        },
      ],
      { actor: "user" },
    );
    if (!r.ok) throw new Error(r.error.message);
    compare(r.doc);

    // The same look, not only the same elements.
    const node = r.doc.nodes.n_rich00001 as Extract<RuneNode, { type: "heading" }>;
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() => root.render(<RichText node={node} attrs={{}} />));
    const styles = [...host.querySelectorAll("[data-rune-run]")].map((el) => [
      el.localName,
      el.getAttribute("href"),
      (el as HTMLElement).style.color,
      (el as HTMLElement).style.fontSize,
    ]);
    expect(styles).toEqual([
      ["strong", null, "", ""],
      ["span", null, `var(--color-${color.token.slice(6)})`, "1.5em"],
      ["a", "/", "inherit", ""],
    ]);
    act(() => root.unmount());
  });
});
