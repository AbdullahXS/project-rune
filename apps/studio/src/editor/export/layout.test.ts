import { exportPageSvg } from "@rune/compiler";
import { type Asset, commit, createDocument, createId } from "@rune/document";
import { afterEach, describe, expect, it } from "vitest";
import { exportFonts, exportStyles, toDataUrl, today, withSizes } from "./layout.ts";

const file = (kind: "image" | "font", mime: string, n: string) =>
  ({
    id: createId("a"),
    kind,
    name: "File",
    ...(kind === "image" && { origin: "upload" }),
    storage: {
      key: `local/${n.repeat(64)}`,
      sha256: n.repeat(64),
      mime,
      bytes: 9,
      ...(kind === "image" && { width: 80, height: 60 }),
    },
  }) as unknown as Asset;

/** A page with a background picture and words in an uploaded font. */
function design() {
  const picture = file("image", "image/png", "a");
  const font = file("font", "font/woff2", "b");
  const start = createDocument({ name: "Test", kind: "graphic" });
  const pageId = start.pageOrder[0]!;
  const face = {
    family: "Own Face",
    source: "asset",
    assetId: font.id,
    weights: [400],
    fallback: "serif",
  };
  const layers = [{ type: "image", assetId: picture.id, size: "cover" }];
  const result = commit(
    start,
    [
      { type: "asset.add", params: { asset: picture } },
      { type: "asset.add", params: { asset: font } },
      { type: "token.upsert", params: { group: "font", key: "own", value: face } },
      {
        type: "node.insert",
        params: {
          parentId: start.pages[pageId]!.rootId,
          node: {
            type: "section",
            style: { base: { backgroundLayers: layers, height: "50vh" } },
            children: [],
          },
        },
      },
    ] as never,
    { actor: "user", ids: createId },
  );
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return { doc: result.doc, pageId, picture: picture.id, font: font.id };
}

describe("styles of an export", () => {
  const long = new Uint8Array(200_000).map((_, i) => (i * 31) % 256);
  const good = toDataUrl(long, "image/png");

  it("hold background pictures and fonts of any size, unchanged", () => {
    const { doc, pageId, picture, font } = design();
    // Base64 with what looks like a height of the window in it.
    const tricky = `${good.slice(0, 5000)}5vh+${good.slice(5004)}`;
    const letters = toDataUrl(long, "font/woff2");
    const css = exportStyles(
      doc,
      pageId,
      new Map([
        [picture, tricky],
        [font, letters],
      ]),
    );
    expect(css.includes(`url("${tricky}")`)).toBe(true);
    expect(css.includes(`src:url("${letters}") format("woff2")`)).toBe(true);
    // What an SVG carries: the same font, and no picture.
    const assetUrls = new Map([
      [picture, tricky],
      [font, letters],
    ]);
    const faces = exportFonts(doc, { assetUrls, fontCss: "@font-face{}", warnings: [] });
    expect(faces.startsWith("@font-face{}")).toBe(true);
    expect(faces.includes(`src:url("${letters}")`)).toBe(true);
    expect(faces).not.toContain("image/png");
    expect(css).toContain("height:450px");
    expect(css).not.toContain("blob:");
  });

  it("take no address that Rune did not write itself", () => {
    const { doc, pageId, picture, font } = design();
    const rest = "A".repeat(9000);
    const hostile = [
      `data:text/html;base64,${rest}`,
      `data:image/svg+xml;base64,${rest}`,
      `data:image/svg+xml,<svg onload='x()'>${rest}</svg>`,
      `data:image/png,${rest}`,
      `https://evil.example/${rest}`,
      `javascript:${rest}`,
      `data:image/png;base64,${rest}");}@import url("https://evil.example/x.css`,
      `data:image/png;base64,${rest}</style><script>x()</script>`,
      `data:image/png;base64,${rest}\\22`,
      `data:image/png;base64,${rest}\n}`,
      ` ${good}`,
    ];
    for (const url of hostile) {
      const css = exportStyles(
        doc,
        pageId,
        new Map([
          [picture, url],
          [font, url],
        ]),
      );
      expect(css, url.slice(0, 40)).not.toContain(rest.slice(0, 200));
      expect(css, url.slice(0, 40)).not.toMatch(/evil|<|@import|javascript|url\(/);
    }
  });
});

describe("the day in a file name", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  // Each is another day in Greenwich.
  it.each([
    ["Asia/Kolkata", "2026-12-28T19:00:00Z", "00:30", "2026-12-29"],
    ["Pacific/Auckland", "2026-12-31T11:30:00Z", "00:30", "2027-01-01"],
    ["America/New_York", "2026-03-01T04:30:00Z", "23:30", "2026-02-28"],
    ["America/Los_Angeles", "2027-01-01T07:30:00Z", "23:30", "2026-12-31"],
  ])("in %s", (place, moment, clock, day) => {
    process.env.TZ = place;
    const now = new Date(moment);
    // The zone is really in force.
    expect(now.toTimeString().slice(0, 5)).toBe(clock);
    expect(moment.slice(0, 10)).not.toBe(day);
    expect(today(now)).toBe(day);
  });
});

it("draws words without a size of their own as large as the page shows them", () => {
  const start = createDocument({ name: "Test", kind: "graphic" });
  const pageId = start.pageOrder[0]!;
  const parentId = start.pages[pageId]!.rootId;
  const at = { position: "absolute", left: 10, top: 10, width: 200, height: 40 };
  const words = (type: string, props: object, more: object = {}) => ({
    type,
    props,
    style: { base: { ...at, ...more } },
  });
  const children = [
    words("link", { text: "walks.example", href: "https://walks.example/" }),
    words("heading", { text: "Walks", level: 3 }),
    words("text", { text: "Small" }, { fontSize: 11 }),
  ];
  const node = { type: "section", style: { base: { width: 400, height: 300 } }, children };
  const result = commit(
    start,
    [{ type: "node.insert", params: { parentId, node } }] as Parameters<typeof commit>[1],
    { actor: "user", ids: createId },
  );
  if (!result.ok) throw new Error(JSON.stringify(result));
  const made = exportPageSvg(
    withSizes(result.doc, pageId, (key) => (key ? 18.72 : 16)),
    pageId,
    { view: { width: 400, height: 300 } },
  );
  if (!made.ok) throw new Error(made.reason);
  const size = (text: string) =>
    new RegExp(`<text[^>]* font-size="([\\d.]+)"[^>]*>(?:<tspan[^>]*>)?${text}`).exec(
      made.svg,
    )?.[1];
  expect([size("walks.example"), size("Walks"), size("Small")]).toEqual(["16", "18.72", "11"]);
  // The design itself stays as it is.
  expect(result.doc.nodes[parentId]!.style.base.fontSize).toBeUndefined();
});
