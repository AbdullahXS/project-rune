import { type Advances, setMeasurer } from "@rune/compiler";
import { commit, createDocument, type Operation, sequentialIds } from "@rune/document";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, expect, it, vi } from "vitest";
import { buildExport, defaultSettings } from "./formats.ts";

const steps: string[] = [];
/** Letters of the font are 20 wide, of the one that stands in for it until it is there 5. */
const letters = (width: number) =>
  setMeasurer({
    advances: (_doc, _node, offsets): Advances => ({
      x: offsets.map((o) => o * width),
      hyphen: width,
      ascent: 12,
      descent: 4,
    }),
    rows: () => null,
  });
vi.mock("./font-cache.ts", async (original) => ({
  ...(await original<typeof import("./font-cache.ts")>()),
  loadWebFonts: async () => {
    steps.push("fonts");
    return null;
  },
}));
vi.mock("../editorial/measurer.ts", async (original) => ({
  ...(await original<typeof import("../editorial/measurer.ts")>()),
  settleMeasures: async () => {
    steps.push("settled");
    letters(20);
  },
}));
afterEach(() => setMeasurer(null));

it("sets the lines of a website with its fonts, also when these come late", async () => {
  const doc = createDocument({ name: "Late", ids: sequentialIds() });
  const pageId = doc.pageOrder[0]!;
  const op = (type: string, params: object) => ({ type, params }) as unknown as Operation;
  const base = { position: "absolute", left: 0, top: 0, width: 400, height: 200, fontSize: 16 };
  const node = (id: string, own: object) => ({ id, type: "text", ...own });
  const made = commit(
    doc,
    [
      op("node.insert", {
        parentId: doc.pages[pageId]!.rootId,
        node: {
          type: "section",
          children: [
            node("n_first00001", { props: { text: "word ".repeat(40).trim() }, style: { base } }),
            node("n_second0001", {
              props: { text: "" },
              style: { base: { ...base, left: 500, height: 900 } },
            }),
          ],
        },
      }),
      op("flow.link", { fromId: "n_first00001", toId: "n_second0001" }),
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  letters(5);
  const { blob } = await buildExport(
    made.doc,
    { ...defaultSettings(made.doc, pageId), format: "website" },
    { selection: [] },
  );
  // The blobs of jsdom have no arrayBuffer().
  const bytes = await new Promise<ArrayBuffer>((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(blob);
  });
  const page = strFromU8(unzipSync(new Uint8Array(bytes))["index.html"]!);
  // Four words and their spaces are 380 wide.
  expect(/class="rln"[^>]*>([^<]*)</.exec(page)?.[1]?.trim()).toBe("word word word word");
  expect(steps).toEqual(["fonts", "settled"]);
});
