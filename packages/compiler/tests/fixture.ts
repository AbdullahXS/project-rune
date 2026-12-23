import {
  commit,
  createDocument,
  type Operation,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { iconAsset } from "@rune/graphics";

export const HOSTILE = `"><script>alert(1)</script>{'x'} & </title>`;

export const bytes = (s: string) => new TextEncoder().encode(s);

export function apply(doc: RuneDocument, ops: Operation[]): RuneDocument {
  const result = commit(doc, ops, { actor: "user", ids: sequentialIds("op") });
  if (!result.ok) throw new Error(`${result.error.opType}: ${result.error.message}`);
  return result.doc;
}

export const assets = new Map([
  ["a_image000001", { bytes: bytes("png"), fileName: '../../"Photo <1>.PNG' }],
  ["a_font0000001", { bytes: bytes("woff2"), fileName: "Brand.woff2" }],
]);

/** Two pages using every node type, a component with overrides, motion and uploaded assets. */
export function richDocument(): RuneDocument {
  const base = createDocument({
    name: 'Acme "Co"',
    ids: sequentialIds(),
    now: "2026-01-01T00:00:00.000Z",
  });
  const home = base.pageOrder[0] as string;
  const root = base.pages[home]?.rootId as string;
  const icon = { ...iconAsset("heart", { ids: sequentialIds("icon") }), id: "a_icon0000001" };
  const star = { ...iconAsset("star", { ids: sequentialIds("star") }), id: "a_icon0000002" };
  const storage = { bytes: 10, sha256: "0".repeat(64) };
  let doc = apply(base, [
    {
      type: "asset.add",
      params: {
        asset: {
          id: "a_image000001",
          kind: "image",
          name: "Photo",
          origin: "upload",
          storage: { ...storage, key: "k/p.png", mime: "image/png", width: 800, height: 600 },
        },
      },
    },
    {
      type: "asset.add",
      params: {
        asset: {
          id: "a_font0000001",
          kind: "font",
          name: "Brand",
          storage: { ...storage, key: "k/f.woff2", mime: "font/woff2" },
        },
      },
    },
    { type: "asset.add", params: { asset: icon } },
    { type: "asset.add", params: { asset: star } },
    {
      type: "token.upsert",
      params: {
        group: "font",
        key: "display",
        value: {
          family: "Brand Sans",
          source: "asset",
          assetId: "a_font0000001",
          weights: [400, 700],
          fallback: "sans-serif",
        },
      },
    },
    {
      type: "node.insert",
      params: {
        parentId: root,
        node: {
          id: "n_section00001",
          type: "section",
          style: { base: { paddingTop: { token: "space.xl" } } },
          children: [
            {
              id: "n_heading00001",
              type: "heading",
              props: { text: HOSTILE, level: 1 },
              motion: { entrance: { preset: "rise" }, loop: { preset: "float" } },
            },
            {
              id: "n_frame0000001",
              type: "frame",
              motion: { entrance: { preset: "fade", stagger: 100 } },
              children: [
                { id: "n_text00000001", type: "text", props: { text: "one\ntwo" } },
                {
                  id: "n_link00000001",
                  type: "link",
                  props: { text: "Pricing", href: "/pricing#plans", newTab: true },
                  motion: { hover: { preset: "lift" } },
                },
              ],
            },
            {
              id: "n_image0000001",
              type: "image",
              props: { assetId: "a_image000001" },
              a11y: { alt: "A <photo>" },
              motion: { scroll: { preset: "parallax", intensity: 0.5 } },
            },
            { id: "n_icon00000001", type: "icon", props: { assetId: icon.id } },
            { id: "n_divider00001", type: "divider" },
            {
              id: "n_card00000001",
              type: "frame",
              name: "Card",
              children: [
                {
                  id: "n_cardtitle001",
                  type: "heading",
                  name: "Title",
                  props: { text: "Card", level: 2 },
                },
                { id: "n_cardcta00001", type: "button", name: "CTA", props: { label: "Go" } },
                { id: "n_cardicon0001", type: "icon", name: "Badge", props: { assetId: icon.id } },
                { id: "n_cardphoto001", type: "image", name: "Photo" },
                {
                  id: "n_cardnote0001",
                  type: "text",
                  name: "Note",
                  props: { text: "secret" },
                  hidden: true,
                },
              ],
            },
          ],
        },
      },
    },
    {
      type: "component.create",
      params: {
        nodeId: "n_card00000001",
        name: "Card",
        componentId: "c_card00000001",
        instanceId: "n_instance0001",
      },
    },
  ]);
  doc = apply(doc, [
    {
      type: "node.insert",
      params: {
        parentId: "n_section00001",
        node: {
          id: "n_instance0002",
          type: "instance",
          props: {
            componentId: "c_card00000001",
            overrides: {
              n_cardtitle001: { text: "Second" },
              n_cardcta00001: { href: "/", text: "Home" },
              n_cardicon0001: { assetId: star.id },
              n_cardphoto001: { assetId: "a_image000001" },
              n_cardnote0001: { hidden: false },
            },
          },
        },
      },
    },
    {
      type: "page.add",
      params: {
        pageId: "p_pricing00001",
        rootId: "n_root00000002",
        name: "Pricing",
        slug: "pricing",
      },
    },
  ]);
  doc = apply(doc, [
    { type: "node.setAnchor", params: { nodeId: "n_divider00001", anchor: "plans" } },
    { type: "node.setAnchor", params: { nodeId: "n_instance0002", anchor: "second" } },
    { type: "node.setAnchor", params: { nodeId: "n_cardtitle001", anchor: "inner" } },
  ]);
  return doc;
}
