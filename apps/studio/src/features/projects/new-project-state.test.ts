import { validateDocument } from "@rune/document";
import { catalogFor } from "@rune/patterns/catalog";
import { getDevice, getSize } from "@rune/patterns/sizes";
import { describe, expect, it } from "vitest";
import { WORKSPACES } from "../../workspaces/registry.ts";
import { setupOf } from "../../workspaces/setup.ts";
import {
  CUSTOM,
  choose,
  devicesFor,
  entriesFor,
  filmOf,
  includeOf,
  initialState,
  nameOf,
  type SetupState,
  sizeOf,
  startIn,
  toggleFrame,
  visibleEntries,
} from "./new-project-state.ts";
import { BLANK, buildProject } from "./project-builder.ts";

const graphic = startIn("social");
const custom = (width: string, height: string, unit: SetupState["custom"]["unit"]): SetupState => ({
  ...graphic,
  sizeId: CUSTOM,
  custom: { width, height, unit },
});

describe("sizes", () => {
  it("has a default per type", () => {
    expect(sizeOf(initialState)).toBeNull();
    expect(sizeOf(startIn("app"))).toEqual({ width: 393, height: 852 });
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
      ...startIn("app"),
      palette: "midnight",
      deviceId: "android",
      excluded: ["card"],
    };
    expect(choose(state, { workspace: "print" })).toMatchObject({
      workspace: "print",
      kind: "graphic",
      templateId: BLANK,
      palette: "midnight",
      deviceId: null,
      excluded: [],
    });
  });
  it("leaves screens out but never the last one", () => {
    let state = choose(startIn("presentation"), { templateId: "gfx-deck-pitch" });
    expect(includeOf(state)).toBeUndefined();
    state = toggleFrame(state, "problem");
    expect(includeOf(state)).toEqual(["title", "solution", "traction", "team", "ask"]);
    for (const key of ["title", "solution", "traction", "team", "ask"])
      state = toggleFrame(state, key);
    expect(includeOf(state)).toHaveLength(1);
  });
  it("searches and filters within a type", () => {
    expect(visibleEntries("app", "", "bank").map((e) => e.id)).toEqual(["ui-banking"]);
    expect(visibleEntries("print", "Posters", "").every((e) => e.category === "Posters")).toBe(
      true,
    );
    expect(visibleEntries("website", "", "zzzz")).toEqual([]);
  });
});

describe("workspaces", () => {
  it("have two starting points of their own, sizes that exist and a blank start", async () => {
    for (const { id, kind } of WORKSPACES) {
      const setup = setupOf(id);
      expect(entriesFor(id).length, id).toBeGreaterThanOrEqual(2);
      for (const c of setup.categories) {
        if (c === "Business cards" && id === "logo") continue;
        expect(visibleEntries(id, c, "").length, `${id}: ${c}`).toBeGreaterThan(0);
      }
      for (const s of setup.sizes) expect(getSize(s) ?? getDevice(s), `${id}: ${s}`).toBeDefined();
      const state = startIn(id);
      const film = filmOf(state);
      const doc = await buildProject({
        workspace: id,
        kind: state.kind,
        templateId: BLANK,
        name: nameOf(state),
        size: sizeOf(state) ?? undefined,
        ...film,
      });
      expect(validateDocument(doc), id).toMatchObject({ ok: true });
      expect(doc.meta).toMatchObject({ workspace: id, kind });
      const comps = Object.values(doc.compositions ?? {});
      expect(comps.length, id).toBe(setup.film ? 1 : 0);
      if (setup.film) expect(comps[0]).toMatchObject({ fps: film?.fps, duration: film?.seconds });
      expect(Object.keys(doc.scenes ?? {}).length, id).toBe(id === "three-d" ? 1 : 0);
      const drawings = Object.values(doc.assets).filter((a) => a.kind === "vector");
      expect(drawings.length, id).toBe(id === "logo" || id === "illustration" ? 1 : 0);
    }
  });

  it("make every film template, with light, a camera and something solid in 3D", async () => {
    for (const id of ["video", "motion", "three-d"] as const) {
      for (const entry of entriesFor(id)) {
        for (const sizeId of ["hd", "reel"]) {
          // The sample films are shot in one format.
          if (entry.sizes && !entry.sizes.includes(sizeId)) continue;
          const state = { ...choose(startIn(id), { templateId: entry.id }), sizeId };
          const size = sizeOf(state) ?? undefined;
          const doc = await buildProject({
            workspace: id,
            kind: "graphic",
            templateId: entry.id,
            name: entry.name,
            size,
            fps: 30,
          });
          expect(validateDocument(doc), entry.id).toMatchObject({ ok: true });
          const comp = Object.values(doc.compositions ?? {})[0];
          expect(comp, entry.id).toMatchObject({ ...size, fps: 30, duration: entry.seconds });
          if (id !== "three-d") continue;
          const types = Object.values(Object.values(doc.scenes ?? {})[0]?.objects ?? {}).map(
            (o) => o.type,
          );
          expect(types).toEqual(expect.arrayContaining(["camera", "light"]));
          expect(types.some((t) => t === "shape" || t === "text")).toBe(true);
        }
      }
    }
  });

  it("refuse a film without a usable length", () => {
    expect(filmOf(startIn("website"))).toBeNull();
    expect(filmOf({ ...startIn("video"), seconds: "12" })).toEqual({ fps: 25, seconds: 12 });
    for (const seconds of ["", "0", "abc", "4000"])
      expect(filmOf({ ...startIn("video"), seconds })).toBeNull();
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
