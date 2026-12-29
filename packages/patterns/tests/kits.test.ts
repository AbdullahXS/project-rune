import { exportSite, validateExport } from "@rune/compiler";
import { loadDocument, type RuneDocument, sequentialIds, validateDocument } from "@rune/document";
import { analyze } from "@rune/quality";
import { describe, expect, it } from "vitest";
import { catalogFor, entrySizes } from "../src/catalog.ts";
import { createGraphicProject, DESIGNS } from "../src/graphic/index.ts";
import { createUiProject, UI_SCREENS } from "../src/ui/index.ts";

const NOW = "2026-01-01T00:00:00.000Z";
const make = (kind: "ui" | "graphic", id: string, extra = {}) =>
  (kind === "ui" ? createUiProject : createGraphicProject)(id, {
    name: "T",
    now: NOW,
    ids: sequentialIds(),
    ...extra,
  });

describe("the delivery app as a prototype", () => {
  const actions = (doc: RuneDocument) =>
    Object.values(doc.nodes).flatMap((n) => n.interactions?.click?.[0]?.actions ?? []);

  it("leads from the list to the dish, to a sheet over it and to the basket", () => {
    const doc = make("ui", "ui-food");
    const slugs = new Set(doc.pageOrder.map((id) => `/${doc.pages[id]!.slug}`));
    const all = actions(doc);
    const goes = all.flatMap((a) => (a.do === "go" ? [a.href] : []));
    expect(goes.filter((href) => !slugs.has(href))).toEqual([]);
    expect(new Set(goes)).toEqual(new Set(["/kitchen", "/dish", "/basket", "/tracking"]));
    const [opened] = all.flatMap((a) => (a.do === "open" ? [a.pageId] : []));
    expect(doc.pages[opened!]).toMatchObject({ name: "Added", overlay: { position: "bottom" } });
    expect(all.some((a) => a.do === "close") && all.some((a) => a.do === "back")).toBe(true);
    expect(doc.settings.prototype?.device).toEqual({ width: 393, height: 852 });
    // Each of them follows its rule and not a plain link beside it.
    const both = Object.values(doc.nodes).filter(
      (n) => n.interactions && JSON.stringify(n.props).includes('"href"'),
    );
    expect(both).toEqual([]);
  });

  it("stays whole when screens are left out", () => {
    const some = make("ui", "ui-food", { include: ["dish", "basket"] });
    expect(actions(some).some((a) => a.do === "open")).toBe(false);
    expect(actions(some).some((a) => a.do === "go" && a.href === "/basket")).toBe(true);
    const alone = make("ui", "ui-food", { include: ["added"] });
    expect(alone.pages[alone.pageOrder[0]!]?.overlay).toBeUndefined();
  });
});

function problems(doc: RuneDocument, severities = ["error"]) {
  return analyze(doc)
    .filter((f) => severities.includes(f.severity))
    .map((f) => f.message);
}

for (const kind of ["ui", "graphic"] as const) {
  const built = catalogFor(kind).filter((e) => (kind === "ui" ? UI_SCREENS : DESIGNS)[e.id]);
  describe(`${kind} templates`, () => {
    for (const entry of built) {
      describe(entry.id, () => {
        const doc = make(kind, entry.id);

        it("builds a valid document with every frame", () => {
          expect(validateDocument(doc)).toMatchObject({ ok: true });
          expect(loadDocument(JSON.parse(JSON.stringify(doc)))).toMatchObject({ ok: true });
          expect(doc.meta.kind).toBe(kind);
          expect(doc.pageOrder.map((id) => doc.pages[id]!.name)).toEqual(
            entry.frames.map((f) => f.name),
          );
          const spots = doc.pageOrder.map((id) => {
            const page = doc.pages[id]!;
            expect(page.artboard, page.name).toBeDefined();
            return `${page.position!.x},${page.position!.y}`;
          });
          expect(new Set(spots).size).toBe(spots.length);
        });

        it("passes the quality checks, text contrast included", () => {
          expect(problems(doc)).toEqual([]);
          expect(
            analyze(doc)
              .filter((f) => f.rule === "contrast")
              .map((f) => f.message),
          ).toEqual([]);
        });

        it("has only working links", () => {
          expect(
            analyze(doc)
              .filter((f) => f.rule.endsWith("link"))
              .map((f) => f.message),
          ).toEqual([]);
        });

        it("exports", () => {
          const { files } = exportSite(doc);
          expect(validateExport(files).problems).toEqual([]);
          expect(files.has("index.html")).toBe(true);
        });

        it("follows a chosen palette, appearance and frame selection", () => {
          const first = entry.frames[0]!.key;
          const last = entry.frames[entry.frames.length - 1]!.key;
          const include = [...new Set([first, last])];
          for (const paletteId of ["midnight", "citrus-pop", "crimson-night"]) {
            const changed = make(kind, entry.id, { paletteId, include });
            expect(problems(changed)).toEqual([]);
            expect(changed.pageOrder).toHaveLength(include.length);
            expect(changed.dna.color.accent!.value).not.toBe(doc.dna.color.accent!.value);
          }
          if (entry.appearance) {
            const dark = make(kind, entry.id, { mode: "dark" });
            expect(problems(dark)).toEqual([]);
          }
        });

        if (kind === "graphic") {
          it("composes every size it offers", () => {
            for (const size of entrySizes(entry)) {
              const sized = make(kind, entry.id, { size });
              expect(sized.pages[sized.pageOrder[0]!]!.artboard).toEqual({
                width: size.width,
                height: size.height,
              });
              expect(problems(sized)).toEqual([]);
            }
          });
        }
      });
    }
  });
}
