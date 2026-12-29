import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { actionsOf, loadDocument, type RuneDocument } from "../src/index.ts";

/** Projects as earlier versions of Rune wrote them. Never edit or regenerate these files. */
const dir = new URL("./fixtures/", import.meta.url);

describe("projects from earlier versions", () => {
  it.each(readdirSync(dir).filter((f) => f.startsWith("project-")))(
    "%s opens unchanged",
    (file) => {
      const raw: unknown = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
      const loaded = loadDocument(structuredClone(raw));
      expect(loaded).toMatchObject({ ok: true });
      // Nothing is rewritten on opening, so an older Rune could still read what is saved back.
      if (loaded.ok) expect(loaded.doc).toEqual(raw);
    },
  );
});

/** Every field that came with 0.5.0 is in the sample of that version. ADR-0040. */
describe("the project of 0.5.0", () => {
  const text = readFileSync(new URL("project-2026-12-beta.json", dir), "utf8");
  const doc = JSON.parse(text) as RuneDocument;
  const assets = Object.values(doc.assets);
  const nodes = Object.values(doc.nodes);
  const layers = Object.values(doc.compositions ?? {}).flatMap((c) => Object.values(c.layers));
  const does = nodes.flatMap((n) => actionsOf(n));
  const fields: Record<string, unknown> = {
    "asset.tags": assets.find((a) => a.tags),
    "asset.addedAt": assets.find((a) => a.addedAt),
    "asset.from": assets.find((a) => a.from?.version),
    "asset.credit.note": assets.find((a) => a.credit?.note),
    "asset.credit.proof": assets.find((a) => a.credit?.proof),
    "asset.wide": assets.find((a) => a.kind === "image" && a.wide),
    "asset.chart.source": assets.find((a) => a.kind === "vector" && a.chart?.source?.date),
    "component.from": Object.values(doc.components ?? {}).find((c) => c.from),
    "color.spot": Object.values(doc.dna.color).find((c) => c.spot),
    "settings.prototype.startPageId": doc.settings.prototype?.startPageId,
    "settings.prototype.device": doc.settings.prototype?.device,
    "go.transition": does.find((a) => a.do === "go" && a.transition),
    "open.transition": does.find((a) => a.do === "open" && a.transition),
    "interactions.hover": nodes.find((n) => n.interactions?.hover),
    "interactions.delay": nodes.find((n) => n.interactions?.delay),
    "node.stays": nodes.find((n) => n.stays),
    "node.fills": nodes.find((n) => n.fills),
    "property.slot": Object.values(doc.componentSets ?? {})
      .flatMap((s) => s.properties)
      .find((p) => p.kind === "slot"),
    "languages.list": doc.languages?.list.find((l) => l.currency),
    "languages.texts": doc.languages?.texts?.de,
    "languages.pages": doc.languages?.pages?.de,
    "style.flowAround": nodes.find((n) => n.style.base.flowAround),
    "style.fontAxes": nodes.find((n) => n.style.base.fontAxes),
    keepPitch: layers.find((l) => l.type === "video" && l.props.keepPitch),
    ...Object.fromEntries(
      (["video", "comp", "scene"] as const).map((type) => [
        `${type}.time`,
        layers.find((l) => l.type === type && l.props.time?.keys),
      ]),
    ),
  };
  it.each(Object.keys(fields))("has %s", (name) => expect(fields[name]).toBeTruthy());
});
