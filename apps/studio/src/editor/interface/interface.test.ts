import {
  commit,
  createDocument,
  type NodeSpec,
  type Operation,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { contrastRatio, parseColor, type Rgba } from "@rune/graphics";
import { PALETTES, paletteOperations } from "@rune/presets";
import { describe, expect, it } from "vitest";
import { hexOf, toHsl } from "../colour/maths.ts";
import { exportLosses } from "../export/check.ts";
import { defaultSettings } from "../export/formats.ts";
import { between, classNames, cssOf, measurements, prettyCss, tokensOf } from "./code-model.ts";
import { keepKnown } from "./keep-known.ts";
import { op } from "./ops.ts";
import { isDark, otherTheme } from "./theme.ts";

const apply = (doc: RuneDocument, ops: Operation[]): RuneDocument => {
  const r = commit(doc, ops, { actor: "user", ids: sequentialIds("op") });
  if (!r.ok) throw new Error(`${r.error.opType}: ${r.error.message}`);
  return r.doc;
};
const start = () =>
  createDocument({ name: "T", ids: sequentialIds(), now: "2026-01-01T00:00:00.000Z" });
const rootOf = (doc: RuneDocument) => doc.pages[doc.pageOrder[0] as string]?.rootId as string;

const THEME = "g_theme001";
const LIGHT = "i_light001";
const DARK = "i_dark0001";
const COUNT = "y_count001";

function designed(): RuneDocument {
  const doc = start();
  return apply(doc, [
    op("modeGroup.add", {
      groupId: THEME,
      name: "Theme",
      modes: [
        { id: LIGHT, name: "Light" },
        { id: DARK, name: "Dark" },
      ],
    }),
    op("mode.setValue", {
      groupId: THEME,
      modeId: DARK,
      group: "color",
      key: "text",
      value: "#fafafa",
    }),
    op("variable.add", { id: COUNT, name: "Count", value: 0 }),
    op("node.insert", {
      parentId: rootOf(doc),
      node: {
        type: "section",
        id: "n_card000001",
        name: "Price card",
        style: { base: { backgroundColor: { token: "color.surface" }, paddingTop: 20 } },
        modes: { [THEME]: DARK },
        children: [
          {
            type: "text",
            id: "n_words00001",
            name: "Price card",
            props: { text: "20" },
            style: { base: { color: { token: "color.text" } } },
            bind: { text: COUNT },
          },
        ],
      },
    }),
  ]);
}

describe("the other theme", () => {
  const readable = (theme: Record<string, Rgba>, roles: Record<string, string | undefined>) => {
    const by = (role: string) =>
      Object.keys(roles).flatMap((k) => (roles[k] === role ? (theme[k] as Rgba) : []));
    const pairs = [...by("text"), ...by("muted"), ...by("accent")].flatMap((fg) =>
      [...by("bg"), ...by("surface")].map((bg) => [fg, bg] as const),
    );
    pairs.push(...by("on-accent").flatMap((fg) => by("accent").map((bg) => [fg, bg] as const)));
    return pairs.map(([a, b]) => contrastRatio(a, b));
  };

  it("can be read in every design system that Rune ships, unlike turned colours", () => {
    let ours = 0;
    let simple = 0;
    let total = 0;
    for (const { colors } of PALETTES) {
      const doc = start();
      const { dna } = apply(doc, paletteOperations(doc.dna, colors));
      const roles = Object.fromEntries(Object.entries(dna.color).map(([k, c]) => [k, c.role]));
      const changed = otherTheme(dna);
      const made: Record<string, Rgba> = {};
      const turned: Record<string, Rgba> = {};
      for (const [key, c] of Object.entries(dna.color)) {
        const was = parseColor(c.value) as Rgba;
        made[key] = parseColor(changed[key] ?? c.value) as Rgba;
        const { h, s, l } = toHsl(was);
        turned[key] = parseColor(`hsl(${h}, ${s * 100}%, ${(1 - l) * 100}%)`) as Rgba;
      }
      const good = readable(made, roles);
      total += good.length;
      ours += good.filter((r) => r < 4.5).length;
      simple += readable(turned, roles).filter((r) => r < 4.5).length;
      expect(
        isDark({
          ...dna,
          color: Object.fromEntries(
            Object.entries(dna.color).map(([k, c]) => [k, { ...c, value: hexOf(made[k] as Rgba) }]),
          ),
        }),
      ).toBe(!isDark(dna));
    }
    console.log(`unreadable pairs of ${total}: ${ours}, by turning colours round: ${simple}`);
    expect(ours).toBe(0);
    expect(simple).toBeGreaterThan(0);
  });
});

describe("code for developers", () => {
  it("writes readable CSS with class names from layer names, in the element's modes", () => {
    const doc = designed();
    const nodes = ["n_card000001", "n_words00001"].map((id) => doc.nodes[id]!);
    expect([...classNames(nodes).values()]).toEqual(["price-card", "price-card-2"]);
    const css = cssOf(doc, nodes);
    expect(css).toContain(".price-card {\n  --color-text: #fafafa;");
    expect(css).toContain("  background-color: var(--color-surface);");
    expect(css).not.toContain("r-n_");
    expect(tokensOf(doc, nodes)).toEqual([
      { path: "color.surface", value: "#F4F5F7", swatch: "#F4F5F7" },
      { path: "color.text", value: "#fafafa", swatch: "#fafafa" },
    ]);
  });
  it("leaves strings, addresses and pseudo-classes whole", () => {
    expect(prettyCss('.a:hover{content:"a;b{c:d}";background:url(x:y;z);color:red;}')).toBe(
      '.a:hover {\n  content: "a;b{c:d}";\n  background: url(x:y;z);\n  color: red;\n}',
    );
    expect(prettyCss("@media (max-width:9px){.a{color:red}}")).toBe(
      "@media (max-width:9px) {\n  .a {\n    color: red\n  }\n}",
    );
  });
  it("measures from the edges around and between two elements", () => {
    const a = { x: 10, y: 10, w: 20, h: 20 };
    expect(measurements(a, null, { x: 0, y: 0, w: 100, h: 50 }, null)).toEqual([
      ["Width", "20px"],
      ["Height", "20px"],
      ["From left", "10px"],
      ["From top", "10px"],
      ["To right", "70px"],
      ["To bottom", "20px"],
    ]);
    expect(between(a, { x: 50, y: 12, w: 5, h: 5 })).toEqual({ across: 20, down: null });
    expect(between({ x: 50, y: 12, w: 5, h: 5 }, a)).toEqual({ across: 20, down: null });
  });
});

describe("other places that carry interactions", () => {
  it("pastes only what the target project knows", () => {
    const spec: NodeSpec = {
      type: "button",
      props: { label: "Go" },
      modes: { [THEME]: DARK, g_other001: "i_other001" },
      bind: { shown: { match: "all", tests: [{ variable: COUNT, is: "above", value: 1 }] } },
      interactions: {
        click: [
          { actions: [{ do: "add", variable: COUNT, by: 1 }, { do: "close" }] },
          { actions: [{ do: "open", pageId: "p_missing001" }] },
        ],
      },
    };
    expect(keepKnown(designed(), spec)).toMatchObject({
      modes: { [THEME]: DARK },
      bind: spec.bind,
      interactions: { click: [spec.interactions?.click?.[0]] },
    });
    const bare = keepKnown(start(), spec);
    expect(bare.modes).toBeUndefined();
    expect(bare.bind).toBeUndefined();
    expect(bare.interactions).toEqual({ click: [{ actions: [{ do: "close" }] }] });
  });
  it("pastes every trigger, and drops one that has nothing left to do", () => {
    const close = [{ actions: [{ do: "close" as const }] }];
    const gone = [{ actions: [{ do: "open" as const, pageId: "p_missing001" }] }];
    const button = { type: "button" as const, props: { label: "Go" } };
    const kept = (interactions: NodeSpec["interactions"]) =>
      keepKnown(start(), { ...button, interactions } as NodeSpec).interactions;
    const delay = { after: 500, rules: close };
    expect(kept({ hover: close, delay })).toEqual({ hover: close, delay });
    expect(kept({ click: close, hover: gone })).toEqual({ click: close });
    expect(kept({ delay: { after: 500, rules: gone } })).toBeUndefined();
  });
  it("says before an export as a picture that interactions are lost", () => {
    const doc = designed();
    const settings = defaultSettings(doc, doc.pageOrder[0] as string);
    const lost = (format: "png" | "svg" | "pdf" | "website") =>
      exportLosses(doc, { ...settings, format }).find((l) => l.id === "interactions")?.nodeIds;
    expect(lost("png")).toEqual(["n_words00001"]);
    expect(lost("svg")).toEqual(["n_words00001"]);
    expect(lost("pdf")).toEqual(["n_words00001"]);
    expect(lost("website")).toBeUndefined();
  });
});
