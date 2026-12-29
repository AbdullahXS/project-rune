import { commit, createDocument, type RuneDocument, sequentialIds } from "@rune/document";
import { meshIssues } from "@rune/mesh";
import { describe, expect, it } from "vitest";
import { buildMockup } from "./build.ts";
import { faceOf, stateOf } from "./face.ts";
import { Form } from "./forms.ts";
import type { MeshStore } from "./kit.ts";
import { MOCKUPS } from "./list.ts";
import { lay, ontoCloth } from "./paint.ts";
import { outdated } from "./watch.ts";

const store =
  (issues: string[]): MeshStore =>
  (mesh) => {
    issues.push(...meshIssues(mesh).map(String));
    return {
      storage: {
        key: `local/${"b".repeat(64)}`,
        sha256: "b".repeat(64),
        bytes: 10,
        mime: "application/x-rune-mesh",
      },
      stats: { points: mesh.pointCount, faces: mesh.faceCount },
    };
  };
const picture = (id: string, from?: { library: string; id: string; version: string }) => ({
  type: "asset.add",
  params: {
    asset: {
      id,
      kind: "image",
      name: "Page",
      origin: "generated",
      storage: {
        key: `local/${"c".repeat(64)}`,
        mime: "image/webp",
        bytes: 10,
        width: 100,
        height: 100,
        sha256: "c".repeat(64),
      },
      ...(from && { from }),
    },
  },
});

describe("mock-ups", () => {
  it("offers at least twenty, each with a name of its own", () => {
    expect(MOCKUPS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(MOCKUPS.map((m) => m.id)).size).toBe(MOCKUPS.length);
    expect(new Set(MOCKUPS.map((m) => m.name)).size).toBe(MOCKUPS.length);
  });

  it.each(MOCKUPS.map((m) => [m.id, m] as const))(
    "%s is a sound scene that shows every face",
    (_, m) => {
      const ids = sequentialIds();
      const issues: string[] = [];
      const base = createDocument({ name: "T", ids });
      const pictures = Object.fromEntries(m.faces.map((f, i) => [f.id, `a_face0${i}00`]));
      const built = buildMockup(m, pictures, store(issues), { ids });
      const made = commit(
        base,
        [...Object.values(pictures).map((id) => picture(id)), ...built.ops] as never,
        { actor: "user", ids },
      );
      if (!made.ok) throw new Error(made.error.message);
      expect(issues).toEqual([]);
      const scene = Object.values(made.doc.scenes ?? {})[0];
      const text = JSON.stringify(scene);
      for (const id of Object.values(pictures)) expect(text).toContain(id);
      expect(Object.values(scene?.objects ?? {}).some((o) => o.type === "camera")).toBe(true);
      expect(Object.values(scene?.objects ?? {}).some((o) => o.type === "light")).toBe(true);
      // Light enough for a computer without a graphics card of its own.
      const faces = Object.values(made.doc.assets).reduce(
        (sum, a) => sum + (a.kind === "mesh" ? a.stats.faces : 0),
        0,
      );
      expect(faces).toBeLessThan(60_000);
    },
  );

  it("builds sound bodies", () => {
    expect(meshIssues(new Form().slab(4, 6, 0.5, 0.4, 0.1).mesh())).toEqual([]);
  });

  it("lays a page on a face", () => {
    // A long website on a screen shows its top; a poster of another shape is shown whole.
    expect(lay({ width: 100, height: 900 }, 200, 100, "screen")).toMatchObject({
      x: 0,
      y: 0,
      width: 200,
    });
    expect(lay({ width: 100, height: 100 }, 200, 100, "print")).toEqual({
      x: 50,
      y: 0,
      width: 100,
      height: 100,
    });
    expect(lay({ width: 105, height: 100 }, 100, 100, "print").height).toBeCloseTo(100);
  });

  it("prints a mark on cloth without its ground", () => {
    const pixels = new Uint8ClampedArray([250, 250, 255, 255, 200, 40, 80, 255]);
    ontoCloth(pixels, "#fafaff", "#efe7d6");
    expect([...pixels]).toEqual([239, 231, 214, 255, 200, 40, 80, 255]);
    const from = { library: "rune-page", id: "p", version: "3 4 print abc #efe7d6" };
    expect(faceOf({ from })).toMatchObject({ state: "abc", cloth: "#efe7d6" });
  });

  it("notices when a page has changed, and only then", () => {
    const ids = sequentialIds();
    const doc = createDocument({ name: "T", ids });
    const pageId = doc.pageOrder[0] as string;
    const m = MOCKUPS[0] as (typeof MOCKUPS)[number];
    const from = {
      library: "rune-page",
      id: pageId,
      version: `300 400 screen ${stateOf(doc, pageId)}`,
    };
    const built = buildMockup(m, { screen: "a_face0000" }, store([]), { ids });
    const made = commit(doc, [picture("a_face0000", from), ...built.ops] as never, {
      actor: "user",
      ids,
    });
    if (!made.ok) throw new Error(made.error.message);
    const comp = built.composition.id;
    expect(outdated(made.doc, comp)).toEqual([]);
    const change = (type: string, params: object): RuneDocument => {
      const next = commit(made.doc, [{ type, params }] as never, { actor: "user", ids });
      if (!next.ok) throw new Error(next.error.message);
      return next.doc;
    };
    const rootId = made.doc.pages[pageId]?.rootId as string;
    const written = change("node.insert", { parentId: rootId, node: { type: "section" } });
    expect(outdated(written, comp).map((a) => a.id)).toEqual(["a_face0000"]);
    expect(faceOf(outdated(written, comp)[0])).toMatchObject({ pageId, width: 300, height: 400 });
    expect(faceOf({ from: { library: "rune-page", id: "x", version: "1e9 1 screen" } })).toBeNull();
  });
});
