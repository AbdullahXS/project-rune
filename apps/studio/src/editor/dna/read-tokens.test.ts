import { exportResolver, exportTokens } from "@rune/compiler";
import { createDocument, type RuneDocument, TOKEN_VALUE_SCHEMAS } from "@rune/document";
import { describe, expect, it } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { importPlan } from "./import-plan.ts";
import { readTokenFiles, readTokens, tokenChanges } from "./read-tokens.ts";

const { dna } = createDocument({ name: "Tokens" });
const read = (json: object) => readTokens(JSON.stringify(json));
const values = (json: object) =>
  Object.fromEntries(read(json).tokens.map((t) => [`${t.group}.${t.key}`, t.value]));

describe("design tokens from a file", () => {
  it("what Rune writes comes back without a change", () => {
    const { tokens, left } = readTokens(exportTokens(dna).json);
    expect(left).toEqual([]);
    expect(tokenChanges(dna, tokens)).toEqual([]);
  });

  it("follows groups, inherited types and links in the ways programs write them", () => {
    expect(
      values({
        brand: {
          $type: "color",
          Blue: { 500: { $value: "#1D3557" } },
          mist: {
            $value: { colorSpace: "srgb", components: [1, 0.5, "none"], alpha: 0.5 },
          },
          wide: {
            $value: { colorSpace: "display-p3", components: [1, 0, 0], hex: "#FF0000" },
          },
        },
        color: { accent: { $value: "{brand.Blue.500}" } },
        spacing: { md: { $type: "dimension", $value: "1.5rem" } },
        cornerRadius: { md: { $type: "dimension", $value: { value: 8, unit: "px" } } },
        duration: { quick: { $type: "duration", $value: "0.2s" } },
        shadow: {
          card: {
            $type: "shadow",
            $value: { color: "{color.accent}", offsetX: "0px", offsetY: "4px", blur: "12px" },
          },
        },
      }),
    ).toEqual({
      "color.brand-blue-500": { value: "#1d3557" },
      "color.brand-mist": { value: "#ff800080" },
      "color.brand-wide": { value: "#ff0000" },
      "color.accent": { value: "#1d3557" },
      "space.md": 24,
      "radius.corner-radius-md": 8,
      "duration.quick": 200,
      "shadow.card": [{ x: 0, y: 4, blur: 12, spread: 0, color: "#1d3557" }],
    });
  });

  it("text styles bring their typeface with them", () => {
    const made = values({
      type: {
        title: {
          $type: "typography",
          $value: {
            fontFamily: ["Lora", "serif"],
            fontSize: "40px",
            fontWeight: "Semi Bold",
            lineHeight: "48px",
            letterSpacing: "-0.4px",
          },
        },
      },
    });
    expect(made["font.lora"]).toMatchObject({ family: "Lora", fallback: "serif" });
    expect(made["text.type-title"]).toEqual({
      font: "lora",
      size: 40,
      weight: 600,
      lineHeight: 1.2,
      letterSpacing: -0.01,
    });
  });

  it("names what it leaves out, and why", () => {
    const { tokens, left } = read({
      a: { $type: "color", $value: "{b}" },
      b: { $type: "color", $value: "{a}" },
      c: { $type: "color", $value: "{missing}" },
      d: { $type: "color", $value: "url(https://evil.example/x)" },
      e: { $type: "strokeStyle", $value: "dashed" },
      f: { $value: 3 },
      g: { $type: "dimension", $value: "3em" },
      h: { $type: "fontFamily", $value: "x;}</style>" },
      i: { $type: "dimension", $value: "999999px" },
    });
    expect(tokens).toEqual([]);
    expect(left.map((l) => l.from)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
    expect(left.every((l) => l.why.length > 5)).toBe(true);
  });

  it("refuses files that are none, or are made to do harm", () => {
    expect(() => readTokens("{")).toThrow("not JSON");
    expect(() => readTokens("[]")).toThrow("no design tokens");
    expect(() => readTokens("{}")).toThrow("no design tokens");
    let deep: object = { $type: "color", $value: "#000000" };
    for (let i = 0; i < 40; i++) deep = { a: deep };
    expect(() => read(deep)).toThrow("too deep");
    const many = Object.fromEntries(
      Array.from({ length: 4000 }, (_, i) => [`c${i}`, { $type: "color", $value: "#000000" }]),
    );
    expect(() => read(many)).toThrow("more than");
    const poison = readTokens(
      '{"__proto__":{"$type":"color","$value":"#ff0000"},"ink":{"$type":"color","$value":"#111111"}}',
    );
    expect(poison.tokens.map((t) => t.key)).toEqual(["ink"]);
    expect(({} as { $value?: string }).$value).toBeUndefined();
  });

  it("only what differs is a change, and Rune's own notes stay", () => {
    const own = structuredClone(dna);
    own.color.accent = {
      value: "#112233",
      role: "accent",
      spot: { name: "Harbour", cmyk: [90, 60, 10, 5] },
    };
    const { tokens } = read({
      color: {
        accent: { $type: "color", $value: "#445566" },
        fresh: { $type: "color", $value: "#abcdef" },
      },
    });
    const changes = tokenChanges(own, tokens);
    expect(changes.map((c) => [c.kind, c.key])).toEqual([
      ["changed", "accent"],
      ["new", "fresh"],
    ]);
    expect(changes[0]!.value).toEqual({ ...own.color.accent, value: "#445566" });
    for (const c of changes) {
      expect(TOKEN_VALUE_SCHEMAS[c.group].safeParse(c.value).success).toBe(true);
    }
  });
});

describe("modes from a resolver file", () => {
  const doc = createDocument({ name: "Modes" });
  const accent = Object.keys(doc.dna.color)[0]!;
  const [font, otherFont] = [Object.keys(doc.dna.font)[0]!, "second"];
  doc.dna.font[otherFont] = { ...doc.dna.font[font]!, family: "Lora" };
  const [space] = Object.keys(doc.dna.space);
  const [text] = Object.keys(doc.dna.text);
  const [radius] = Object.keys(doc.dna.radius);
  const modes = [
    { id: "i_light001", name: "Light", values: {} },
    {
      id: "i_dark0001",
      name: "Dark / night",
      values: {
        color: { [accent]: "#01020380" },
        font: { [font]: otherFont },
        text: { [text!]: { ...doc.dna.text[text!]!, size: 33 } },
      },
    },
  ];
  const varied: RuneDocument = {
    ...doc,
    modeGroups: {
      g_theme001: { id: "g_theme001", name: "Theme", modes },
      g_dense001: {
        id: "g_dense001",
        name: "Density",
        modes: [
          { id: "i_wide0001", name: "Wide", values: {} },
          { id: "i_tight001", name: "Tight", values: { space: { [space!]: 3 } } },
        ],
      },
    },
  };
  const file = { name: "tokens.resolver.json", text: exportResolver(varied)! };
  const apply = (to: RuneDocument, plan: ReturnType<typeof importPlan>) => {
    const store = createEditorStore({ doc: to, save: async () => {} });
    const done = store.getState().dispatch(plan.ops, { label: "Import" });
    if (!done.ok) throw new Error(done.error.message);
    return store.getState().doc;
  };
  const shape = (d: RuneDocument) =>
    Object.values(d.modeGroups ?? {}).map((g) => ({
      name: g.name,
      modes: g.modes.map(({ name, values }) => ({ name, values })),
    }));

  it("what Rune writes comes back whole, in another project and in the same one", () => {
    const read = readTokenFiles([file]);
    expect(read.left).toEqual([]);
    const plain = createDocument({ name: "Empty" });
    const taken = apply(plain, importPlan(plain, read));
    expect(shape(taken)).toEqual(shape(varied));
    expect(importPlan(varied, read)).toMatchObject({ ops: [], rows: [] });
  });

  it("changes only the modes that differ, and takes back what the file no longer varies", () => {
    const older = structuredClone(varied);
    const dark = older.modeGroups!.g_theme001!.modes[1]!;
    dark.values.color = { [accent]: "#ffffff" };
    dark.values.radius = { [radius!]: 77 };
    const plan = importPlan(older, readTokenFiles([file]));
    expect(plan.rows.map((r) => [r.where, r.mode, r.before, r.after])).toEqual([
      [`color.${accent}`, "Dark / night", "#ffffff", "#01020380"],
      [`radius.${radius}`, "Dark / night", 77, undefined],
    ]);
    expect(shape(apply(older, plan))[0]).toEqual(shape(varied)[0]);
  });

  it("follows names of files that were chosen with it, and names the others", () => {
    const resolver = JSON.stringify({
      version: "2025.10",
      sets: { core: { sources: [{ $ref: "parts/core.json" }, { $ref: "lost.json" }] } },
      modifiers: {
        theme: {
          contexts: {
            dark: [{ ink: { $type: "color", $value: "{paper}" } }],
            light: [],
          },
          default: "light",
        },
      },
      resolutionOrder: [{ $ref: "#/sets/core" }, { $ref: "#/modifiers/theme" }],
    });
    const core = JSON.stringify({
      ink: { $type: "color", $value: "#111111" },
      paper: { $type: "color", $value: "#eeeeee" },
    });
    const read = readTokenFiles([
      { name: "brand.resolver.json", text: resolver },
      { name: "core.json", text: core },
    ]);
    expect(read.modes).toEqual([
      {
        name: "theme",
        modes: [
          { name: "light", values: [] },
          { name: "dark", values: [{ group: "color", key: "ink", value: "#eeeeee" }] },
        ],
      },
    ]);
    expect(read.left).toEqual([
      { from: "lost.json", why: expect.stringContaining("was not chosen") },
    ]);
  });

  it("does not run in circles", () => {
    const circle = JSON.stringify({
      version: "2025.10",
      sets: { a: { sources: [{ $ref: "#/sets/a" }] } },
      resolutionOrder: [{ $ref: "#/sets/a" }],
    });
    expect(() => readTokenFiles([{ name: "x.json", text: circle }])).toThrow("circle");
  });
});
