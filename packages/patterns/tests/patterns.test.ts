import { compilePageCss } from "@rune/compiler";
import {
  commit,
  createDocument,
  defaultDNA,
  type NodeSpec,
  type RuneDocument,
  resolveToken,
  sequentialIds,
  type VisualDNA,
  validateDocument,
  visitTokenRefs,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { getPattern, PATTERN_CATEGORIES, PATTERNS, patternsByCategory } from "../src/index.ts";

const trimmedDNA = (): VisualDNA => {
  const dna = defaultDNA();
  delete dna.color.surface;
  delete dna.color.muted;
  delete dna.color.onAccent;
  delete dna.shadow.md;
  delete dna.shadow.lg;
  delete dna.radius.lg;
  delete dna.space.huge;
  delete dna.space.xxxl;
  delete dna.text.display;
  delete dna.text.h1;
  delete dna.text.label;
  dna.illustration.palette = [{ token: "color.accent" }, { token: "color.text" }];
  return dna;
};

/** Barely any tokens: only one colour per essential role, one text style, no space/radius/shadow. */
const minimalDNA = (): VisualDNA => {
  const dna = defaultDNA();
  dna.color = {
    bg: { value: "#FFFFFF", role: "bg" },
    text: { value: "#101217", role: "text" },
    accent: { value: "#3D5AFE", role: "accent" },
  };
  dna.space = {};
  dna.radius = {};
  dna.shadow = {};
  dna.text = { body: { font: "body", size: 17, lineHeight: 1.6, weight: 400 } };
  dna.illustration.palette = [{ token: "color.accent" }];
  return dna;
};

const DNAS: [string, () => VisualDNA][] = [
  ["default", defaultDNA],
  ["trimmed", trimmedDNA],
  ["minimal", minimalDNA],
];

const newDoc = (dna: VisualDNA) => {
  const doc = createDocument({
    name: "t",
    dna,
    ids: sequentialIds(),
    now: "2026-01-01T00:00:00.000Z",
  });
  const pageId = doc.pageOrder[0] as string;
  return { doc, pageId, rootId: (doc.pages[pageId] as { rootId: string }).rootId };
};

function insert(doc: RuneDocument, rootId: string, spec: NodeSpec): RuneDocument {
  const result = commit(doc, [{ type: "node.insert", params: { parentId: rootId, node: spec } }], {
    actor: "user",
  });
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.doc;
}

function walk(spec: NodeSpec, fn: (s: NodeSpec) => void): void {
  fn(spec);
  for (const child of spec.children ?? []) walk(child, fn);
}

describe("registry", () => {
  it("has at least 12 uniquely identified patterns covering every category", () => {
    expect(PATTERNS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(PATTERNS.map((p) => p.id)).size).toBe(PATTERNS.length);
    const byCat = patternsByCategory();
    for (const c of PATTERN_CATEGORIES) expect(byCat[c].length, c).toBeGreaterThan(0);
    expect(byCat.hero.length).toBeGreaterThanOrEqual(2);
  });
  it("getPattern finds by id", () => {
    expect(getPattern("hero-split")?.category).toBe("hero");
    expect(getPattern("nope")).toBeUndefined();
  });
  it("every pattern has metadata", () => {
    for (const p of PATTERNS) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.description.length).toBeGreaterThan(0);
      expect(p.keywords.length).toBeGreaterThan(0);
    }
  });
});

for (const [dnaName, makeDna] of DNAS) {
  describe(`patterns with ${dnaName} DNA`, () => {
    for (const pattern of PATTERNS) {
      describe(pattern.id, () => {
        const dna = makeDna();
        const spec = pattern.build({ dna });

        it("inserts and validates", () => {
          const { doc, rootId } = newDoc(dna);
          const next = insert(doc, rootId, pattern.build({ dna }));
          expect(validateDocument(next)).toMatchObject({ ok: true });
        });

        it("is a section, with no hardcoded ids", () => {
          expect(spec.type).toBe("section");
          walk(spec, (s) => expect(s.id).toBeUndefined());
        });

        it("only references tokens that exist", () => {
          let count = 0;
          walk(spec, (s) => {
            visitTokenRefs([s.style, s.motion], (ref) => {
              count++;
              expect(resolveToken(dna, ref.token), ref.token).toBeDefined();
            });
          });
          if (dnaName === "default") expect(count).toBeGreaterThan(0);
        });

        it("uses no raw colours (hex) or font sizes where a token exists", () => {
          walk(spec, (s) => {
            for (const set of Object.values(s.style ?? {})) {
              for (const [key, value] of Object.entries(set ?? {})) {
                if (key === "fontSize") expect.unreachable("raw fontSize");
                if (typeof value === "string" && value.startsWith("#")) {
                  expect.unreachable(`raw colour on ${key}`);
                }
              }
            }
          });
        });

        it("switches multi-column layouts to one column on tablet/mobile", () => {
          walk(spec, (s) => {
            const base = s.style?.base;
            if (!base) return;
            const small = [s.style?.tablet, s.style?.mobile];
            if (base.display === "grid" && (base.gridColumns ?? 1) > 1) {
              expect(
                small.some((o) => o?.gridColumns === 1),
                `${s.name} grid`,
              ).toBe(true);
            }
            const multi = (s.children?.length ?? 0) > 1;
            if (
              base.display === "flex" &&
              base.flexDirection === "row" &&
              multi &&
              base.flexWrap !== "wrap"
            ) {
              expect(
                small.some((o) => o?.flexDirection === "column"),
                `${s.name} row`,
              ).toBe(true);
            }
          });
        });

        it("has accessible content", () => {
          const levels: number[] = [];
          walk(spec, (s) => {
            const props = (s.props ?? {}) as Record<string, unknown>;
            if (s.type === "heading") {
              levels.push(props.level as number);
              expect((props.text as string).length).toBeGreaterThan(0);
            }
            if (s.type === "button") expect((props.label as string).length).toBeGreaterThan(0);
            if (s.type === "link") expect((props.text as string).length).toBeGreaterThan(0);
            if (s.type === "image") {
              expect(props.assetId).toBeNull();
              expect((s.a11y?.alt ?? "").length).toBeGreaterThan(5);
            }
          });
          const h1 = levels.filter((l) => l === 1).length;
          expect(h1).toBeLessThanOrEqual(1);
          if (pattern.category !== "hero") expect(h1).toBe(0);
          else expect(h1).toBe(1);
        });

        it("compiles to CSS with a mobile media block", () => {
          const { doc, pageId, rootId } = newDoc(dna);
          const next = insert(doc, rootId, pattern.build({ dna }));
          const css = compilePageCss(next, pageId, { mode: "export" });
          expect(css).toMatch(/@media \(max-width:640px\)/);
        });
      });
    }

    it("inserts every pattern into one page without id collisions", () => {
      const dna = makeDna();
      const { doc, rootId } = newDoc(dna);
      let next = doc;
      for (const p of PATTERNS) next = insert(next, rootId, p.build({ dna }));
      expect(validateDocument(next)).toMatchObject({ ok: true });
      expect((next.nodes[rootId] as { children: string[] }).children).toHaveLength(PATTERNS.length);
      const ids = Object.keys(next.nodes);
      expect(new Set(ids).size).toBe(ids.length);
    });
  });
}

describe("fallbacks", () => {
  it("falls back to numbers when a token group is empty", () => {
    const dna = minimalDNA();
    const spec = getPattern("features-grid")?.build({ dna }) as NodeSpec;
    expect(spec.style?.mobile?.paddingTop).toBe(dna.layout.sectionPadding.mobile);
    const container = (spec.children as NodeSpec[])[0] as NodeSpec;
    expect(typeof container.style?.base?.gap).toBe("number");
  });
});
