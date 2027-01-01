/** What a crop hides leaves neither with a website, nor with React, nor with a drawing. */
import {
  commit,
  createDocument,
  createId,
  type RuneDocument,
  validateDocument,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  exportPageSvg,
  exportReact,
  exportSite,
  type PictureCut,
  withCutPictures,
} from "../src/index.ts";

const WHOLE = "the whole picture";
const encoded = (text: string) => new TextEncoder().encode(text);
const storage = (letter: string) => ({
  key: `k/${letter}.png`,
  sha256: letter.repeat(64),
  mime: "image/png" as const,
  bytes: WHOLE.length,
  width: 400,
  height: 200,
});
const asset = (id: string, letter: string) => ({
  id,
  kind: "image",
  name: `Photo ${letter}`,
  origin: "upload",
  storage: storage(letter),
});
const [FIRST, SECOND] = ["a_picture00001", "a_picture00002"];

function run(doc: RuneDocument, ops: unknown[]): RuneDocument {
  const result = commit(doc, ops as never, { actor: "user", ids: createId });
  if (!result.ok) throw new Error(result.error.message);
  return result.doc as RuneDocument;
}

function build(props: object, kind: "ui" | "graphic" = "ui", style: object = {}) {
  let doc = createDocument({ name: "Pictures", kind });
  const page = doc.pages[doc.pageOrder[0] as string]!;
  doc = run(doc, [
    { type: "asset.add", params: { asset: asset(FIRST, "a") } },
    { type: "asset.add", params: { asset: asset(SECOND, "b") } },
    {
      type: "node.insert",
      params: {
        parentId: page.rootId,
        node: {
          type: "section",
          children: [
            { type: "image", props: { assetId: FIRST, ...props }, style: { base: style } },
          ],
        },
      },
    },
  ]);
  const [section] = doc.nodes[page.rootId]!.children;
  const id = doc.nodes[section!]!.children[0]!;
  return { doc, pageId: page.id, id };
}

const crop = { x: 0.25, y: 0, width: 0.5, height: 0.5 };
async function cutting(doc: RuneDocument, make?: (cut: PictureCut) => null) {
  const cuts: PictureCut[] = [];
  const assets = new Map(
    [FIRST, SECOND].map((id) => [id, { bytes: encoded(WHOLE), fileName: "p.png" }]),
  );
  const out = await withCutPictures(doc, async (cut) => {
    cuts.push(cut);
    if (make) return make(cut);
    return { ...storage("c"), width: cut.width, height: cut.height };
  });
  for (const id of Object.keys(out.doc.assets)) {
    if (!assets.has(id)) assets.set(id, { bytes: encoded("only what is seen"), fileName: "p.png" });
  }
  return { ...out, cuts, assets };
}
const all = (files: ReadonlyMap<string, string | Uint8Array>) =>
  [...files.values()]
    .map((f) => (typeof f === "string" ? f : new TextDecoder().decode(f)))
    .join("\n");

describe("a cropped picture", () => {
  it("is replaced by its visible part in every kind of code", async () => {
    const { doc } = build({ crop });
    const { doc: out, cuts, assets } = await cutting(doc);
    expect(cuts).toMatchObject([{ assetId: FIRST, x: 100, y: 0, width: 200, height: 100 }]);
    expect(validateDocument(out).ok).toBe(true);
    for (const build of [exportSite, exportReact]) {
      expect(all(build(doc, { assets }).files)).toContain(WHOLE);
      const files = all(build(out, { assets }).files);
      expect(files).toContain("only what is seen");
      expect(files).not.toContain(WHOLE);
    }
    // The project itself is untouched.
    expect(Object.values(doc.nodes).some((n) => n.type === "image" && n.props.crop)).toBe(true);
  });

  it("is left out rather than sent whole when it cannot be cut", async () => {
    const { doc } = build({ crop });
    const { doc: out, assets, failed } = await cutting(doc, () => null);
    expect(failed).toEqual(["Photo a"]);
    expect(all(exportSite(doc, { assets }).files)).toContain(WHOLE);
    const files = all(exportSite(out, { assets }).files);
    expect(files).toContain("<section");
    expect(files).not.toContain(WHOLE);
  });

  it("is cut in components too, with every picture an instance shows there", async () => {
    let { doc, id } = build({ crop });
    const section = doc.nodes[id]!.parentId!;
    doc = run(doc, [{ type: "component.create", params: { nodeId: id, name: "Card" } }]);
    const component = Object.values(doc.components ?? {})[0]!;
    const instance = doc.nodes[section]!.children[0]!;
    doc = run(doc, [
      {
        type: "node.updateProps",
        params: {
          nodeId: instance,
          props: { overrides: { [component.rootId]: { assetId: SECOND } } },
        },
      },
    ]);
    const { cuts, doc: out, assets } = await cutting(doc);
    expect(new Set(cuts.map((c) => c.assetId))).toEqual(new Set([FIRST, SECOND]));
    expect(all(exportSite(doc, { assets }).files)).toContain(WHOLE);
    const files = all(exportSite(out, { assets }).files);
    expect(files).toContain("only what is seen");
    expect(files).not.toContain(WHOLE);
  });

  it("is levelled before it is cut, because a tilted cut has corners to spare", async () => {
    const { doc } = build({ straighten: 10 });
    const { cuts, doc: out } = await cutting(doc);
    expect(cuts[0]).toMatchObject({ width: 400, height: 200, tilt: 10 });
    expect(cuts[0]!.grow).toBeGreaterThan(1);
    expect(Object.values(out.nodes).some((n) => n.type === "image" && n.props.straighten)).toBe(
      false,
    );
  });
});

describe("a drawing", () => {
  const box = { x: 10, y: 20, width: 100, height: 100 };
  const draw = (props: object, style: object, at = box) => {
    const built = build(props, "graphic", style);
    const { pageId, id } = built;
    const doc = run(built.doc, [
      { type: "page.update", params: { pageId, artboard: { width: 1080, height: 1080 } } },
    ]);
    const parts: unknown[] = [];
    const made = exportPageSvg(doc, pageId, {
      assets: new Map([[FIRST, { bytes: encoded(WHOLE), fileName: "p.png" }]]),
      boxes: { [id]: at, [doc.nodes[id]!.parentId!]: { x: 0, y: 0, width: 1080, height: 1080 } },
      cut: (_, part) => {
        parts.push(part);
        return "data:part";
      },
    });
    if (!made.ok) throw new Error(made.reason);
    return { svg: made.svg, parts };
  };

  it("embeds only what a filled frame shows, in the same place", () => {
    // 400×200 fills 100×100: half as large, and half of its width is over.
    const { svg, parts } = draw({}, { objectFit: "cover" });
    expect(parts).toEqual([{ x: 100, y: 0, width: 200, height: 200 }]);
    expect(svg).toContain('<image x="10" y="20" width="100" height="100" href="data:part"');
    expect(svg).not.toContain("base64");
  });

  it("asks for the right part of a turned and a mirrored picture", () => {
    const seen = { objectFit: "cover", objectPosition: { x: 0, y: 0 } };
    expect(draw({ flip: { horizontal: true } }, seen).parts).toEqual([
      { x: 200, y: 0, width: 200, height: 200 },
    ]);
    // Turned right, its left end is on top.
    expect(draw({ turn: 90 }, seen).parts).toEqual([{ x: 0, y: 0, width: 200, height: 200 }]);
    expect(draw({ turn: 270 }, seen).parts).toEqual([{ x: 200, y: 0, width: 200, height: 200 }]);
  });

  it("leaves whole pictures alone and drops those beside the page", () => {
    const whole = draw({}, {}, { x: 0, y: 0, width: 200, height: 100 });
    expect(whole.parts).toEqual([]);
    expect(whole.svg).toContain("base64");
    expect(draw({}, {}, { x: -500, y: 0, width: 200, height: 100 }).svg).not.toContain("<image");
  });
});

it("names a file after what it is, also when a smaller copy goes out", () => {
  const { files } = exportSite(build({}).doc, {
    assets: new Map([
      [FIRST, { bytes: encoded("a smaller copy"), fileName: "p.png", mime: "image/webp" }],
    ]),
  });
  expect([...files.keys()].filter((f) => f.startsWith("assets/"))).toEqual([
    expect.stringMatching(/^assets\/p-.*\.webp$/),
  ]);
  // The page lays it out as large as the picture in the project.
  expect(files.get("index.html")).toMatch(/width="400" height="200"/);
});
