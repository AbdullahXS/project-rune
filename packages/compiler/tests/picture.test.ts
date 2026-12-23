import { commit, createDocument, createId, type RuneDocument } from "@rune/document";
import { expect, it } from "vitest";
import {
  compileNodeCss,
  compileStylesheet,
  exportReact,
  pictureGeometry,
  renderPage,
  toHtml,
} from "../src/index.ts";

const asset = {
  id: "a_picture00001",
  kind: "image",
  name: "Photo",
  origin: "upload",
  storage: {
    key: "k/p.png",
    sha256: "a".repeat(64),
    mime: "image/png",
    bytes: 10,
    width: 400,
    height: 200,
  },
};

function build(props: object, style: object = {}) {
  const start = createDocument({ name: "Pictures", kind: "ui" });
  const page = start.pages[start.pageOrder[0] as string];
  if (!page) throw new Error("setup");
  const result = commit(
    start,
    [
      { type: "asset.add", params: { asset } },
      {
        type: "node.insert",
        params: {
          parentId: page.rootId,
          node: {
            type: "section",
            children: [{ type: "image", props: { assetId: asset.id, ...props }, style }],
          },
        },
      },
    ] as never,
    { actor: "user", ids: createId },
  );
  if (!result.ok) throw new Error(result.error.message);
  return { doc: result.doc as RuneDocument, pageId: page.id };
}

const html = ({ doc, pageId }: ReturnType<typeof build>) =>
  toHtml(renderPage(doc, pageId, { mode: "export", assetUrl: () => "p.png" }).children);
const css = ({ doc, pageId }: ReturnType<typeof build>) =>
  compileStylesheet(doc, [pageId], { mode: "export" });

it("keeps a plain img when nothing is cropped, flipped or turned", () => {
  const plain = build({ crop: { x: 0, y: 0, width: 1, height: 1 } });
  expect(html(plain)).not.toContain("rp-v");
  expect(css(plain)).not.toContain("rp-v");
});

it("turns a crop into a frame around the picture", () => {
  const edited = build(
    { crop: { x: 0.25, y: 0, width: 0.5, height: 1 }, turn: 90, flip: { horizontal: true } },
    { base: { objectFit: "cover", objectPosition: { x: 20, y: 50 } } },
  );
  expect(html(edited)).toMatch(
    /<span class="r-[\w-]+"><span class="rp-v"><span class="rp-t"><img /,
  );
  const sheet = css(edited);
  // 200×200 of the source remain; turning keeps the square.
  expect(sheet).toContain("aspect-ratio:var(--rp-r, 1)");
  expect(sheet).toContain("transform:translate(-50%,-50%) rotate(90deg) scale(-1,1);");
  expect(sheet).toContain("width:200%;height:100%;left:-50%;top:0%;");
  expect(sheet).toContain("--rp-x:0.2");
});

it("swaps width and height on a quarter turn", () => {
  expect(pictureGeometry({ assetId: null, turn: 270 }, asset.storage)).toMatchObject({
    width: 200,
    height: 400,
  });
});

it("gives a picture with only a height its own width", () => {
  const tall = build({ turn: 180 }, { base: { height: 100 } });
  expect(css(tall)).toContain("width:auto");
});

it("keeps the React source overridable", () => {
  const { doc } = build({ turn: 90 });
  const data = new Map([[asset.id, { bytes: new Uint8Array([1]), fileName: "p.png" }]]);
  const files = [...exportReact(doc, { assets: data }).files.values()].join("\n");
  expect(files).toContain('className={"rp-t"}');
});

it("gives a swapped picture in an instance its own shape", () => {
  const { doc } = build({ turn: 90 });
  const part = Object.values(doc.nodes).find((node) => node.type === "image")!;
  const wide = { width: 800, height: 200 };
  const instance = {
    id: "n_instance0001",
    type: "instance",
    parentId: null,
    children: [],
    style: {},
    props: {
      componentId: "c_card00000001",
      overrides: { [part.id]: { assetId: "a_picture00002" } },
    },
  };
  const sheet = compileNodeCss(instance as never, {
    breakpoints: doc.settings.breakpoints,
    node: (id) => doc.nodes[id],
    assetSize: () => wide,
  });
  // 800×200 turned a quarter is 200×800.
  expect(sheet).toContain(
    `.r-n_instance0001 .r-${part.id},.r-n_instance0001.r-${part.id}{--rp-nw:200px;--rp-nh:800px;--rp-r:0.25;}`,
  );
});

it("levels a picture inside its crop without leaving empty corners", () => {
  const source = { width: 400, height: 200 };
  const level = pictureGeometry({ assetId: "a", straighten: 10 }, source);
  if (!level) throw new Error("setup");
  expect([level.width, level.height]).toEqual([400, 200]);
  // Every corner of the crop, turned back, still lies on the picture.
  const angle = (10 * Math.PI) / 180;
  for (const [x, y] of [
    [200, 100],
    [200, -100],
  ] as const) {
    const back = [
      (x * Math.cos(angle) + y * Math.sin(angle)) / level.grow,
      (y * Math.cos(angle) - x * Math.sin(angle)) / level.grow,
    ] as const;
    expect(Math.abs(back[0])).toBeLessThanOrEqual(200.001);
    expect(Math.abs(back[1])).toBeLessThanOrEqual(100.001);
  }
  expect(css(build({ straighten: 10 }))).toMatch(/transform:rotate\(10deg\) scale\(1\.\d+\)/);
});
