import { createDocument, type RuneDocument, sequentialIds, VisualDNASchema } from "@rune/document";
import {
  applyDnaOperations,
  checkPalette,
  PALETTES,
  paletteFromBrandColor,
  paletteOperations,
} from "@rune/presets";
import { describe, expect, it } from "vitest";
import { createEditorStore, type EditorStore } from "../../store/editor-store.ts";
import { contrastBadges, tokenUses, uniqueKey } from "./dna-model.ts";
import {
  createKit,
  KIT_MAX_BYTES,
  kitFileName,
  parseKitFile,
  serializeKit,
  validKitDna,
} from "./kit-file.ts";

const make = (name = "T"): EditorStore =>
  createEditorStore({ doc: createDocument({ name, ids: sequentialIds() }), save: async () => {} });

/** Inserts a section whose background uses the given colour token. */
function colorUser(store: EditorStore, token: string): string {
  const s = store.getState();
  const rootId = s.doc.pages[s.activePageId]?.rootId ?? "";
  s.dispatch([{ type: "node.insert", params: { parentId: rootId, node: { type: "section" } } }], {
    label: "Insert",
  });
  const id = store.getState().doc.nodes[rootId]?.children[0] ?? "";
  const r = store.getState().dispatch(
    [
      {
        type: "node.updateStyle",
        params: { nodeId: id, target: "base", set: { backgroundColor: { token } } },
      },
    ],
    { label: "Style" },
  );
  expect(r.ok).toBe(true);
  return id;
}

describe("applying a palette", () => {
  it("changes tokens in one undo step and undo restores them", () => {
    const store = make();
    const before = store.getState().doc.dna;
    const palette = PALETTES.find((p) => p.mode !== "light") ?? PALETTES[0];
    if (!palette) throw new Error("no palettes");
    const ops = paletteOperations(before, palette.colors);
    expect(ops.length).toBeGreaterThan(0);
    const r = store.getState().dispatch(ops, { label: "Apply palette" });
    expect(r.ok).toBe(true);
    expect(store.getState().doc.dna.color).not.toEqual(before.color);
    expect(contrastBadges(store.getState().doc.dna).length).toBeGreaterThan(0);
    store.getState().undo();
    expect(store.getState().doc.dna).toEqual(before);
    expect(store.getState().history.past.length).toBe(0);
  });

  it("generate from brand colour applies a palette that passes the contrast audit", () => {
    for (const mode of ["light", "dark"] as const) {
      const store = make();
      const colors = paletteFromBrandColor("#3d5afe", mode);
      expect(checkPalette(colors).every((c) => c.ok)).toBe(true);
      const r = store
        .getState()
        .dispatch(paletteOperations(store.getState().doc.dna, colors), { label: "Brand" });
      expect(r.ok).toBe(true);
      const badges = contrastBadges(store.getState().doc.dna);
      expect(badges.length).toBe(3);
      expect(badges.every((b) => b.ok)).toBe(true);
    }
  });
});

describe("deleting a used colour", () => {
  it("requires a replacement and rewrites references", () => {
    const store = make();
    const id = colorUser(store, "color.accent");
    const doc = store.getState().doc;
    expect(tokenUses(doc, "color.accent").count).toBeGreaterThan(0);
    expect(tokenUses(doc, "color.accent").where.length).toBeGreaterThan(0);

    const refused = store
      .getState()
      .dispatch([{ type: "token.delete", params: { path: "color.accent" } }], { label: "Delete" });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.code).toBe("IN_USE");
    expect(store.getState().doc.dna.color.accent).toBeDefined();

    const ok = store
      .getState()
      .dispatch(
        [{ type: "token.delete", params: { path: "color.accent", reassignTo: "color.text" } }],
        { label: "Delete" },
      );
    expect(ok.ok).toBe(true);
    const next = store.getState().doc;
    expect(next.dna.color.accent).toBeUndefined();
    expect(next.nodes[id]?.style.base?.backgroundColor).toEqual({ token: "color.text" });

    store.getState().undo();
    expect(store.getState().doc.nodes[id]?.style.base?.backgroundColor).toEqual({
      token: "color.accent",
    });
    expect(store.getState().doc.dna.color.accent).toBeDefined();
  });

  it("renaming a token keeps references working in one step", () => {
    const store = make();
    const id = colorUser(store, "color.accent");
    const value = store.getState().doc.dna.color.accent;
    const depth = store.getState().history.past.length;
    const r = store.getState().dispatch(
      [
        { type: "token.upsert", params: { group: "color", key: "brand", value } },
        { type: "token.delete", params: { path: "color.accent", reassignTo: "color.brand" } },
      ],
      { label: "Rename" },
    );
    expect(r.ok).toBe(true);
    expect(store.getState().history.past.length).toBe(depth + 1);
    expect(store.getState().doc.nodes[id]?.style.base?.backgroundColor).toEqual({
      token: "color.brand",
    });
  });
});

describe("brand kits", () => {
  it("save -> apply to another document: diff is right and in-use tokens are kept", () => {
    const source = make("Source");
    const palette = PALETTES[0];
    if (!palette) throw new Error("no palettes");
    source.getState().dispatch(
      [
        ...paletteOperations(source.getState().doc.dna, palette.colors),
        {
          type: "token.upsert",
          params: { group: "color", key: "extra", value: { value: "#123456" } },
        },
      ],
      { label: "Customise" },
    );
    const kit = createKit("Mine", source.getState().doc.dna, new Date(0), "k1");
    expect(kit.createdAt).toBe(kit.updatedAt);
    const valid = validKitDna(kit);
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;

    const target = make("Target");
    // `legacy` exists only in the target and is used by an element; `legacyFree` is unused.
    target.getState().dispatch(
      [
        {
          type: "token.upsert",
          params: { group: "color", key: "legacy", value: { value: "#abcdef" } },
        },
        {
          type: "token.upsert",
          params: { group: "color", key: "legacyFree", value: { value: "#fedcba" } },
        },
      ],
      { label: "Seed" },
    );
    colorUser(target, "color.legacy");
    const doc: RuneDocument = target.getState().doc;
    const { ops, diff } = applyDnaOperations(doc, valid.dna);
    const by = (p: string) => diff.find((d) => d.path === p);
    expect(by("color.extra")?.change).toBe("added");
    expect(by("color.legacy")?.change).toBe("kept-in-use");
    expect(by("color.legacyFree")?.change).toBe("removed");

    const depth = target.getState().history.past.length;
    const r = target.getState().dispatch(ops, { label: "Apply kit" });
    expect(r.ok).toBe(true);
    expect(target.getState().history.past.length).toBe(depth + 1);
    const dna = target.getState().doc.dna;
    expect(dna.color.extra?.value).toBe("#123456");
    expect(dna.color.legacy).toBeDefined();
    expect(dna.color.legacyFree).toBeUndefined();
    target.getState().undo();
    expect(target.getState().doc.dna.color.legacyFree).toBeDefined();
  });

  it(".runekit round-trips and strips the sync source", () => {
    const dna = make().getState().doc.dna;
    const kit = createKit("My / kit", {
      ...dna,
      source: { brandKitId: "x", syncedAt: "2026-01-01T00:00:00.000Z" },
    });
    expect(kit.dna.source).toBeUndefined();
    const parsed = parseKitFile(serializeKit(kit));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(VisualDNASchema.safeParse(parsed.dna).success).toBe(true);
    expect(kitFileName(kit.name)).toBe("My-kit.runekit");
  });

  it(".runekit import rejects malformed, wrong and oversized input with a message", () => {
    const dna = make().getState().doc.dna;
    const good = JSON.parse(serializeKit({ name: "k", dna }));
    const bad: string[] = [
      "not json",
      "[]",
      JSON.stringify({ ...good, format: "other" }),
      JSON.stringify({ ...good, version: 2 }),
      JSON.stringify({ ...good, name: "" }),
      JSON.stringify({ ...good, extra: 1 }),
      JSON.stringify({ ...good, dna: { ...good.dna, color: { accent: { value: "red" } } } }),
      JSON.stringify({ ...good, dna: { color: {} } }),
    ];
    for (const text of bad) {
      const r = parseKitFile(text);
      expect(r.ok, text.slice(0, 40)).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/not a valid brand kit/);
    }
    const big = parseKitFile("x".repeat(KIT_MAX_BYTES + 1));
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.error).toMatch(/at most/);
    // A dangerous key is not a valid token key and never reaches the document.
    const proto = parseKitFile(
      `{"format":"runekit","version":1,"name":"p","dna":{"color":{"__proto__":{"value":"#fff"}}}}`,
    );
    expect(proto.ok).toBe(false);
  });
});

describe("helpers", () => {
  it("uniqueKey produces valid unique keys", () => {
    expect(uniqueKey({ color: 1 }, "color")).toBe("color-2");
    expect(uniqueKey({}, "  12 weird name! ")).toBe("weird-name-");
    expect(uniqueKey({}, "123")).toBe("token");
  });
});
