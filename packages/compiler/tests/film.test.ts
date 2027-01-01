import { commit, createDocument, createId, type RuneDocument } from "@rune/document";
import { expect, it } from "vitest";
import { exportReact, exportSite, renderPage, toHtml } from "../src/index.ts";

const [STILL, TOUR] = ["a_still0000001", "a_tour00000001"];
const file = (id: string, more: object) => ({
  ...{ key: `k/${id}`, sha256: "a".repeat(64), bytes: 10, width: 640, height: 360 },
  ...more,
});
const still = {
  ...{ id: STILL, kind: "image", name: "Still", origin: "upload" },
  storage: file(STILL, { mime: "image/png" }),
};
const tour = {
  ...{ id: TOUR, kind: "video", name: "Tour", origin: "upload" },
  storage: file(TOUR, { mime: "video/mp4", duration: 4, fps: 25, hasAudio: true }),
};

function build(film: object, more: object = {}) {
  const start = createDocument({ name: "Films" });
  const pageId = start.pageOrder[0] as string;
  const image = {
    type: "image",
    props: { assetId: STILL, film: { assetId: TOUR, ...film }, ...more },
    a11y: { alt: "The harbour" },
  };
  const node = { type: "section", children: [image] };
  const made = commit(
    start,
    [
      { type: "asset.add", params: { asset: still } },
      { type: "asset.add", params: { asset: tour } },
      { type: "node.insert", params: { parentId: start.pages[pageId]?.rootId, node } },
    ] as never,
    { actor: "user", ids: createId },
  );
  if (!made.ok) throw new Error(made.error.message);
  return { doc: made.doc as RuneDocument, pageId };
}
const data = (fileName: string) => ({ bytes: new TextEncoder().encode(fileName), fileName });
const assets = new Map([
  [STILL, data("Still.png")],
  [TOUR, data("Tour.mp4")],
]);
const page = (film: object, more: object = {}) => {
  const site = exportSite(build(film, more).doc, { assets });
  const css = String(site.files.get("styles.css"));
  return { html: String(site.files.get("index.html")), css, files: [...site.files.keys()] };
};

it("plays on a website, with its still until then", () => {
  const { html, files } = page({ autoplay: true, loop: true });
  const video = /<video[^>]*>.*?<\/video>/s.exec(html)?.[0] ?? "";
  expect(video).toMatch(/poster="assets\/still-[0-9a-f]+\.png"/);
  expect(video).toContain('aria-label="The harbour"');
  for (const word of ["autoplay", "loop", "muted", "playsinline"]) expect(video).toContain(word);
  expect(video).not.toContain("controls");
  // Whoever wants less motion sees the still.
  expect(video).toMatch(
    /<source src="assets\/tour-[0-9a-f]+\.mp4" type="video\/mp4" media="\(prefers-reduced-motion: no-preference\)">/,
  );
  expect(video).not.toContain("</source>");
  expect(files.filter((f) => f.endsWith(".mp4"))).toHaveLength(1);
});

it("waits for the visitor when it does not play by itself, and never surprises with sound", () => {
  const { html } = page({ controls: true, sound: true });
  expect(html).toContain("controls");
  expect(html).not.toMatch(/<video[^>]*(autoplay|muted)/);
  expect(html).not.toContain("prefers-reduced-motion: no-preference");
  expect(page({ controls: true }).html).toMatch(/<video[^>]*muted/);
  expect(page({ autoplay: true, sound: true }).html).toMatch(/<video[^>]*muted/);
  // Nothing else could start it.
  expect(page({}).html).toMatch(/<video[^>]*controls/);
});

it("keeps the crop of its picture", () => {
  const crop = { x: 0.25, y: 0, width: 0.5, height: 1 };
  const { html, css } = page({ autoplay: true }, { crop });
  expect(html).toMatch(/class="rp-t"><video/);
  expect(css).toMatch(/ :is\(img,video\)\{position:absolute;max-width:none;width:200%/);
});

it("is a still wherever nothing can move", () => {
  const { doc, pageId } = build({ autoplay: true });
  const drawn = renderPage(doc, pageId, { mode: "export", assetUrl: (id) => `${id}.file` });
  const html = toHtml(drawn.children);
  expect(html).toContain(`src="${STILL}.file"`);
  expect(html).not.toContain("<video");
});

it("shows the still and says so when the film is not there", () => {
  const { doc } = build({ autoplay: true });
  const site = exportSite(doc, { assets: new Map([[STILL, data("Still.png")]]) });
  expect(String(site.files.get("index.html"))).not.toContain("<video");
  expect(site.warnings.join()).toContain("Tour");
});

it("plays in React too", () => {
  const { files } = exportReact(build({ autoplay: true, loop: true }).doc, { assets });
  const code = [...files].filter(([path]) => /\.tsx$/.test(path)).map(([, text]) => String(text));
  const all = code.join("\n");
  expect(all).toMatch(/<video/);
  expect(all).toMatch(/autoPlay/);
  expect(all).toMatch(/playsInline/);
  expect(all).toMatch(/<source/);
});

it("stays inside its column, and leaves other pages as they were", () => {
  expect(page({ autoplay: true }).css).toContain("video{max-width:100%");
  const { doc } = build({ autoplay: true });
  const without = structuredClone(doc);
  for (const node of Object.values(without.nodes)) {
    if (node.type === "image") delete node.props.film;
  }
  const site = exportSite(without, { assets });
  expect(String(site.files.get("styles.css"))).not.toContain("video");
  expect([...site.files.keys()].some((f) => f.endsWith(".mp4"))).toBe(false);
});
