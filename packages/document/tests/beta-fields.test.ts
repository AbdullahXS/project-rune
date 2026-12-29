import { describe, expect, it } from "vitest";
import {
  assetFiles,
  loadDocument,
  startPage,
  translationOf,
  validateDocument,
} from "../src/index.ts";
import { failCode, insert, mustCommit, rootOf } from "./helpers.ts";
import { betaProject, credit, ID, op } from "./helpers-beta.ts";

const doc = betaProject();

describe("assets", () => {
  it("notes the same about several at once, and keeps what is not named", () => {
    const next = mustCommit(doc, [
      op("asset.describe", {
        assetIds: [ID.photo, ID.film],
        addTags: ["sea", "job 12"],
        removeTags: ["summer"],
        credit: { license: "Own work" },
        clearCredit: ["until"],
        from: null,
      }),
    ]);
    expect(next.assets[ID.photo]).toMatchObject({
      tags: ["sea", "job 12"],
      credit: { author: "Ada Example", license: "Own work", note: "Not for billboards." },
    });
    expect(next.assets[ID.photo]?.credit).not.toHaveProperty("until");
    expect(next.assets[ID.photo]).not.toHaveProperty("from");
    expect(next.assets[ID.film]).toMatchObject({ tags: ["sea", "job 12"] });
  });
  it("leaves nothing empty behind", () => {
    const next = mustCommit(doc, [
      op("asset.describe", {
        assetIds: [ID.photo],
        removeTags: ["sea", "summer"],
        clearCredit: ["author", "license", "until", "note", "proof"],
      }),
    ]);
    expect(next.assets[ID.photo]).not.toHaveProperty("tags");
    expect(next.assets[ID.photo]).not.toHaveProperty("credit");
  });
  it("is not for the assistant", () => {
    expect(
      failCode(doc, [op("asset.describe", { assetIds: [ID.photo], addTags: ["x"] })], "ai"),
    ).toBe("FORBIDDEN");
  });
  it("counts the proof of a licence as a file of the asset, never as what it shows", () => {
    const files = assetFiles(doc.assets[ID.photo]!);
    expect(files.map((f) => f.mime)).toEqual(["image/png", "application/pdf"]);
    expect(files[1]).toEqual({
      sha256: credit.proof.sha256,
      mime: "application/pdf",
      bytes: 1200,
      large: true,
    });
    expect(assetFiles(doc.assets[ID.chart]!)).toHaveLength(1);
  });
  it("says that a picture is stored in Display P3, or nothing", () => {
    expect(doc.assets[ID.photo]).toHaveProperty("wide", true);
    const bad = structuredClone(doc) as unknown as { assets: Record<string, { wide: unknown }> };
    bad.assets[ID.photo]!.wide = false;
    expect(validateDocument(bad).ok).toBe(false);
  });
});

describe("prototypes", () => {
  it("begins with the chosen screen, or the first page", () => {
    expect(startPage(doc)).toBe(doc.pageOrder[0]);
    const two = mustCommit(doc, [
      op("page.add", { pageId: "p_second001", name: "Second", slug: "second" }),
      op("settings.update", { prototype: { startPageId: "p_second001" } }),
    ]);
    expect(startPage(two)).toBe("p_second001");
    const gone = mustCommit(two, [op("page.delete", { pageId: "p_second001" })]);
    expect(gone.settings).not.toHaveProperty("prototype");
    expect(startPage(gone)).toBe(doc.pageOrder[0]);
  });
  it("forgets a first screen that became an overlay, and keeps the device", () => {
    const next = mustCommit(doc, [
      op("page.add", { pageId: "p_second001", name: "Second", slug: "second" }),
      op("settings.update", {
        prototype: { startPageId: "p_second001", device: { width: 390, height: 844 } },
      }),
      op("page.setOverlay", { pageId: "p_second001", overlay: { position: "centre" } }),
    ]);
    expect(next.settings.prototype).toEqual({ device: { width: 390, height: 844 } });
  });
  it("does not begin with an overlay", () => {
    expect(failCode(doc, [op("settings.update", { prototype: { startPageId: ID.menu } })])).toBe(
      "INVALID_TARGET",
    );
  });
  it("lets go of an overlay that is gone in every trigger", () => {
    const next = mustCommit(doc, [op("page.delete", { pageId: ID.menu })]);
    expect(next.nodes[rootOf(next)]).not.toHaveProperty("interactions");
    expect(Object.keys(next.nodes[ID.go]?.interactions ?? {})).toEqual(["click"]);
  });
  it("a page itself only waits", () => {
    const rules = [{ actions: [{ do: "back" }] }];
    expect(
      failCode(doc, [
        op("node.setInteractions", { nodeId: rootOf(doc), interactions: { click: rules } }),
      ]),
    ).toBe("INVALID_RESULT");
  });
  it("lets an element stay or scroll", () => {
    const next = mustCommit(doc, [op("node.setStays", { nodeId: ID.section, stays: false })]);
    expect(next.nodes[ID.section]).not.toHaveProperty("stays");
  });
});

describe("slots", () => {
  const add = (node: Record<string, unknown>) => insert(ID.instance, { type: "text", ...node });
  it("hold elements that say which part they fill, and nothing else", () => {
    expect(doc.nodes[ID.instance]?.children).toEqual([ID.own]);
    expect(failCode(doc, [add({})])).toBe("INVALID_TARGET");
    expect(failCode(doc, [add({ type: "section", fills: ID.slot })])).toBe("INVALID_TARGET");
  });
  it("lets an element move in and out", () => {
    const out = mustCommit(doc, [op("node.move", { nodeId: ID.own, parentId: ID.section })]);
    expect(out.nodes[ID.own]).not.toHaveProperty("fills");
    const back = mustCommit(out, [
      op("node.move", { nodeId: ID.own, parentId: ID.instance, fills: ID.slot }),
    ]);
    expect(back.nodes[ID.own]).toMatchObject({ parentId: ID.instance, fills: ID.slot });
    expect(failCode(out, [op("node.move", { nodeId: ID.own, parentId: ID.instance })])).toBe(
      "INVALID_TARGET",
    );
  });
  it("copies the contents with the instance", () => {
    const next = mustCommit(doc, [
      op("node.duplicate", { nodeId: ID.instance, newId: "n_second001" }),
    ]);
    const [child] = next.nodes.n_second001!.children;
    expect(next.nodes[child!]).toMatchObject({ fills: ID.slot, props: { text: "Own words" } });
  });
  it("puts the contents into place when an instance is detached", () => {
    const next = mustCommit(doc, [
      op("component.detach", { instanceId: ID.instance, newId: "n_free00001" }),
    ]);
    const slot = next.nodes[next.nodes.n_free00001!.children[1]!]!;
    expect(slot.children).toEqual([ID.own]);
    expect(next.nodes[ID.own]).not.toHaveProperty("fills");
    expect(translationOf(next, "de", next.nodes.n_free00001!.children[0]!)).toEqual({
      words: { text: "Karte" },
    });
  });
  it("follows the same part into another variant", () => {
    const next = mustCommit(doc, [
      op("componentSet.addProperty", {
        setId: ID.set,
        propertyId: "q_size00001",
        name: "Size",
        kind: "choice",
        options: ["Small"],
      }),
      op("componentSet.addVariant", {
        fromId: ID.component,
        componentId: "c_large0001",
        values: { q_size00001: "Large" },
      }),
      op("instance.choose", { nodeId: ID.instance, values: { q_size00001: "Large" } }),
    ]);
    const slots = next.componentSets?.[ID.set]?.properties.flatMap((p) =>
      p.kind === "slot" ? p.parts : [],
    );
    expect(slots).toHaveLength(2);
    expect(next.nodes[ID.own]?.fills).toBe(slots?.[1]);
  });
  it("is not set like a value", () => {
    expect(
      failCode(doc, [
        op("instance.setProperty", {
          nodeId: ID.instance,
          propertyId: ID.slotProperty,
          value: "x",
        }),
      ]),
    ).toBe("INVALID_TARGET");
  });
});

describe("languages", () => {
  it("keeps the words of copies and drops those of what is gone", () => {
    const copied = mustCommit(doc, [
      op("node.duplicate", { nodeId: ID.title, newId: "n_title0002" }),
    ]);
    expect(translationOf(copied, "de", "n_title0002")).toEqual(translationOf(doc, "de", ID.title));
    const less = mustCommit(copied, [op("node.delete", { nodeId: ID.title })]);
    expect(translationOf(less, "de", ID.title)).toBeUndefined();
    expect(translationOf(less, "de", "n_title0002")).toBeDefined();
    // The title was all there is in Arabic.
    const none = mustCommit(less, [op("node.delete", { nodeId: "n_title0002" })]);
    expect(Object.keys(none.languages?.texts ?? {})).toEqual(["de"]);
  });
  it("lists a language once, and never the design's own", () => {
    expect(failCode(doc, [op("language.set", { lang: doc.meta.lang })])).toBe("CONFLICT");
    expect(failCode(doc, [op("meta.update", { lang: "de" })])).toBe("CONFLICT");
    const moved = mustCommit(doc, [op("language.set", { lang: "ar", currency: null, index: 0 })]);
    expect(moved.languages?.list).toEqual([{ lang: "ar" }, { lang: "de", currency: "EUR" }]);
  });
  it("goes with all its words", () => {
    const one = mustCommit(doc, [op("language.remove", { lang: "de" })]);
    expect(Object.keys(one.languages?.texts ?? {})).toEqual(["ar"]);
    expect(one.languages).not.toHaveProperty("pages");
    expect(mustCommit(one, [op("language.remove", { lang: "ar" })])).not.toHaveProperty(
      "languages",
    );
  });
  it("counts the colours in translated words", () => {
    expect(
      failCode(
        mustCommit(doc, [
          op("token.upsert", { group: "color", key: "sea", value: { value: "#003355" } }),
          op("language.translate", {
            lang: "de",
            texts: {
              [ID.title]: {
                words: {
                  text: "Meer",
                  runs: [{ start: 0, end: 4, color: { token: "color.sea" } }],
                },
              },
            },
          }),
        ]),
        [op("token.delete", { path: "color.sea" })],
      ),
    ).toBe("IN_USE");
    expect(
      failCode(doc, [
        op("language.translate", {
          lang: "de",
          texts: {
            [ID.title]: {
              words: { text: "Meer", runs: [{ start: 0, end: 4, color: { token: "color.no" } }] },
            },
          },
        }),
      ]),
    ).toBe("NOT_FOUND");
  });
  it("comes back with an earlier version", () => {
    const bare = mustCommit(doc, [
      op("language.translate", { lang: "de", texts: { [ID.title]: null } }),
    ]);
    const all = mustCommit(bare, [op("version.restore", { document: doc })]);
    expect(all.languages).toEqual(doc.languages);
    const one = mustCommit(bare, [op("version.restore", { document: doc, nodeId: ID.title })]);
    expect(translationOf(one, "de", ID.title)).toEqual(translationOf(doc, "de", ID.title));
  });
});

describe("time curves", () => {
  it("may stand still and run backwards", () => {
    const clip = doc.compositions?.[ID.comp]?.layers[ID.clip];
    expect(clip?.type === "video" && clip.props.time?.keys?.map((k) => k.v)).toEqual([0, 2, 2, 0]);
  });
  it("is set and taken away like every property", () => {
    const at = { compositionId: ID.comp, layerId: ID.clip, path: "props.time" };
    const next = mustCommit(doc, [op("layer.set", at)]);
    expect(next.compositions?.[ID.comp]?.layers[ID.clip]?.props).not.toHaveProperty("time");
    expect(failCode(doc, [op("layer.set", { ...at, value: { v: -1 } })])).toBe("INVALID_RESULT");
  });
});

/** A document as bare JSON, to put into it what no operation would. */
interface Loose {
  [key: string]: Loose;
}

describe("files of a newer Rune", () => {
  const change = (edit: (doc: Loose) => void) => {
    const next = structuredClone(doc) as unknown as Loose;
    edit(next);
    return loadDocument(next);
  };
  const node = (d: Loose, id: string) => d.nodes![id]!;
  const cases: [string, (d: Loose) => void][] = [
    ["a new part of the project", (d) => Object.assign(d, { weather: {} })],
    ["a new field of an element", (d) => Object.assign(node(d, ID.title), { scent: "rose" })],
    [
      "a new style, and a new choice of an old one",
      (d) => Object.assign(node(d, ID.title).style!.base!, { gleam: 1, display: "ring" }),
    ],
    ["a new kind of element", (d) => Object.assign(node(d, ID.title), { type: "hologram" })],
    [
      "a new action",
      (d) =>
        Object.assign(node(d, ID.go), {
          interactions: { click: [{ actions: [{ do: "sing", song: "x" }] }] },
        }),
    ],
    [
      "a new field inside one of several shapes",
      (d) =>
        Object.assign(node(d, ID.title).style!.base!, {
          flowAround: { distance: 3, side: "left" },
        }),
    ],
  ];
  it.each(cases)("%s is newer, not damaged", (_name, edit) => {
    expect(change(edit)).toMatchObject({
      ok: false,
      reason: "too-new",
      message: "Made with a newer version of Rune. Update Rune to open it.",
    });
  });
  it.each<[string, (d: Loose) => void]>([
    ["a wrong number", (d) => Object.assign(node(d, ID.title).props!, { level: 99 })],
    [
      "a wrong number beside something new",
      (d) => Object.assign(node(d, ID.title), { scent: "rose", children: 5 }),
    ],
    ["a missing kind", (d) => delete node(d, ID.title).type],
    ["an element that is gone", (d) => delete d.nodes![ID.title]],
  ])("%s is damage", (_name, edit) => {
    expect(change(edit)).toMatchObject({ ok: false, reason: "invalid" });
  });
});
