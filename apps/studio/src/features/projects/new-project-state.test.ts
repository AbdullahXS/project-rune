import { validateDocument } from "@rune/document";
import { catalogFor } from "@rune/patterns/catalog";
import { describe, expect, it } from "vitest";
import {
  CUSTOM,
  choose,
  devicesFor,
  includeOf,
  initialState,
  nameOf,
  type SetupState,
  sizeOf,
  toggleFrame,
  visibleEntries,
} from "./new-project-state.ts";
import { BLANK, buildProject } from "./project-builder.ts";

const graphic: SetupState = { ...initialState, kind: "graphic" };
const custom = (width: string, height: string, unit: SetupState["custom"]["unit"]): SetupState => ({
  ...graphic,
  sizeId: CUSTOM,
  custom: { width, height, unit },
});

describe("sizes", () => {
  it("has a default per type", () => {
    expect(sizeOf(initialState)).toBeNull();
    expect(sizeOf({ ...initialState, kind: "ui" })).toEqual({ width: 393, height: 852 });
    expect(sizeOf(graphic)).toEqual({ width: 1080, height: 1080 });
  });
  it("converts physical units at 96 px per inch and turns the sheet", () => {
    expect(sizeOf(custom("210", "297", "mm"))).toEqual({ width: 794, height: 1123 });
    expect(sizeOf(custom("8.5", "11", "in"))).toEqual({ width: 816, height: 1056 });
    expect(sizeOf({ ...graphic, sizeId: "a4", orientation: "landscape" })).toEqual({
      width: 1123,
      height: 794,
    });
  });
  it("refuses unusable custom sizes", () => {
    for (const [w, h] of [
      ["", "100"],
      ["0", "100"],
      ["abc", "1"],
      ["20000", "100"],
    ] as const) {
      expect(sizeOf(custom(w, h, "px")), `${w}×${h}`).toBeNull();
    }
  });
  it("suits devices to the layout of a kit", () => {
    const phone = catalogFor("ui").find((e) => e.layout === "phone");
    const desktop = catalogFor("ui").find((e) => e.layout === "computer");
    expect(devicesFor(phone).every((d) => d.family === "phone")).toBe(true);
    expect(devicesFor(desktop).map((d) => d.id)).toContain("laptop");
    expect(devicesFor(undefined).map((d) => d.id)).toContain("watch");
  });
});

describe("choices", () => {
  it("prefills the name from the template until one is typed", () => {
    expect(nameOf(initialState)).toBe("Untitled website");
    const picked = choose(initialState, { templateId: "saas-product" });
    expect(nameOf(picked)).toBe("SaaS product");
    expect(nameOf({ ...picked, name: "Mine" })).toBe("Mine");
  });
  it("keeps colours and fonts when the type changes, but not size or screens", () => {
    const state: SetupState = {
      ...initialState,
      kind: "ui",
      palette: "midnight",
      deviceId: "android",
      excluded: ["card"],
    };
    expect(choose(state, { kind: "graphic" })).toMatchObject({
      templateId: BLANK,
      palette: "midnight",
      deviceId: null,
      excluded: [],
    });
  });
  it("leaves screens out but never the last one", () => {
    let state = choose({ ...initialState, kind: "graphic" }, { templateId: "gfx-deck-pitch" });
    expect(includeOf(state)).toBeUndefined();
    state = toggleFrame(state, "problem");
    expect(includeOf(state)).toEqual(["title", "solution", "traction", "team", "ask"]);
    for (const key of ["title", "solution", "traction", "team", "ask"])
      state = toggleFrame(state, key);
    expect(includeOf(state)).toHaveLength(1);
  });
  it("searches and filters within a type", () => {
    expect(visibleEntries("ui", "", "bank").map((e) => e.id)).toEqual(["ui-banking"]);
    expect(visibleEntries("graphic", "Posters", "").every((e) => e.category === "Posters")).toBe(
      true,
    );
    expect(visibleEntries("website", "", "zzzz")).toEqual([]);
  });
});

describe("buildProject", () => {
  it("makes a blank project of each type at the chosen size", async () => {
    for (const kind of ["website", "ui", "graphic"] as const) {
      const doc = await buildProject({
        kind,
        templateId: BLANK,
        name: "N",
        size: kind === "website" ? undefined : { width: 198, height: 242 },
        paletteId: "midnight",
      });
      expect(validateDocument(doc)).toMatchObject({ ok: true });
      expect(doc.meta.kind).toBe(kind);
      expect(doc.dna.color.bg?.value).toBe("#0B0D12");
      const page = doc.pages[doc.pageOrder[0]!]!;
      expect(page.artboard).toEqual(kind === "website" ? undefined : { width: 198, height: 242 });
    }
  });
  it("applies a brand kit's colours", async () => {
    const source = await buildProject({ kind: "website", templateId: "saas-product", name: "A" });
    const doc = await buildProject({
      kind: "graphic",
      templateId: "gfx-launch",
      name: "B",
      kit: { id: "k1", dna: source.dna, syncedAt: "2026-01-01T00:00:00.000Z" },
    });
    expect(doc.dna.color.accent?.value).toBe(source.dna.color.accent?.value);
    expect(doc.dna.source?.brandKitId).toBe("k1");
  });
  it("refuses a template of another type", async () => {
    await expect(buildProject({ kind: "ui", templateId: "gfx-launch", name: "x" })).rejects.toThrow(
      /Unknown template/,
    );
  });
});
