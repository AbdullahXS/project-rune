import type { VisualDNA } from "@rune/document";
import { describe, expect, it } from "vitest";
import { airOf, balanced, looksFor, withAir } from "./balance.ts";
import { FAMILIES, fontFor, nearestWeight, weightOps } from "./fonts.ts";
import { linkAround, rangeLook } from "./look.ts";
import { cleanText, pastedSegments, segmentsFromHtml } from "./paste.ts";
import { offsetAt, placeAt } from "./rich-edit.ts";
import { withoutExactWeight } from "./use-type.ts";

describe("pasted text", () => {
  it("keeps basic formatting and nothing else", () => {
    expect(
      segmentsFromHtml(
        '<p style="color:red;position:fixed">One <b>two</b> <i onclick="x()">three</i></p><p><u>four</u><br>five</p>',
        false,
      ),
    ).toEqual([
      { text: "One " },
      { text: "two", format: { weight: 700 } },
      { text: " " },
      { text: "three", format: { italic: true } },
      { text: "\n" },
      { text: "four", format: { underline: true } },
      { text: "\n" },
      { text: "five" },
    ]);
  });

  it("drops scripts, frames, pictures and unsafe addresses", () => {
    const words = segmentsFromHtml(
      `<script>a()</script><style>b{}</style><iframe srcdoc="c"></iframe><svg><script>d()</script></svg><img src=x onerror=e()>
      <a href="javascript:f()">g</a><a href="data:text/html,h">i</a><a href=" https://example.com/ ">j</a>`,
      false,
    );
    expect(words.map((s) => s.text).join("")).toBe("gij");
    expect(words.flatMap((s) => s.format?.href ?? [])).toEqual(["https://example.com/"]);
  });

  it("does not trust its own clipboard entry", () => {
    const from = (rune: string) =>
      pastedSegments(
        {
          getData: (t) => (t === "application/x-rune-text" ? rune : t === "text/plain" ? "P" : ""),
        },
        { single: false, plain: false },
      );
    const bad = JSON.stringify({
      text: "x",
      runs: [{ start: 0, end: 1, color: "red;}</style>" }],
    });
    expect(from(bad)).toEqual([{ text: "P" }]);
    expect(from("{")).toEqual([{ text: "P" }]);
    expect(from(JSON.stringify({ text: "ab", runs: [{ start: 1, end: 2, weight: 700 }] }))).toEqual(
      [{ text: "a" }, { text: "b", format: { weight: 700 } }],
    );
  });

  it("puts a heading on one line and takes control characters out", () => {
    expect(cleanText("a\r\nb\u0000c\u00a0d", true)).toBe("a bc d");
  });
});

describe("the look of a range", () => {
  const runs = [
    { start: 0, end: 4, weight: 700, italic: true },
    { start: 4, end: 8, weight: 700, href: "/a" },
  ];
  it("tells what is shared and what is mixed", () => {
    expect(rangeLook("abcdefghij", runs, 0, 8)).toEqual({
      weight: 700,
      italic: "mixed",
      href: "mixed",
    });
    expect(rangeLook("abcdefghij", runs, 4, 4)).toEqual({ weight: 700, italic: true });
    expect(rangeLook("abcdefghij", runs, 9, 10)).toEqual({});
  });
  it("finds the link around a caret", () => {
    expect(linkAround(runs, 6)).toEqual({ start: 4, end: 8, href: "/a" });
    expect(linkAround(runs, 2)).toBeNull();
  });
});

describe("places in drawn text", () => {
  it("go to an offset and back, over lines and ranges", () => {
    const el = document.createElement("p");
    el.innerHTML =
      '<span class="rl">One <strong data-rune-run="0">two</strong></span><span class="rl"><br></span><span class="rl">end</span>';
    // "One two\n\nend"
    for (const at of [0, 3, 5, 7, 8, 9, 12]) expect(offsetAt(el, ...placeAt(el, at))).toBe(at);
  });
});

describe("fonts", () => {
  it("offers families the document accepts, each once", () => {
    expect(new Set(FAMILIES.map((f) => `${f.source}:${f.family}`)).size).toBe(FAMILIES.length);
    for (const f of FAMILIES) {
      expect(f.family).toMatch(/^[A-Za-z0-9][A-Za-z0-9 -]*$/);
      expect(f.weights.every((w) => w >= 100 && w <= 900 && w % 100 === 0)).toBe(true);
    }
  });
  const dna = {
    font: { body: { family: "Inter", source: "google", weights: [400], fallback: "sans-serif" } },
    text: {
      title: { font: "body", size: 60, lineHeight: 1, weight: 700 },
      body: { font: "body", size: 16, lineHeight: 1.5, weight: 400 },
    },
  } as unknown as VisualDNA;
  it("reuses a font the design has and loads a weight it lacks", () => {
    const inter = FAMILIES.find((f) => f.family === "Inter")!;
    expect(fontFor(dna, inter)).toMatchObject({ key: "body", ops: [] });
    expect(weightOps(dna, "body", 700)[0]?.params).toMatchObject({
      value: { weights: [400, 700] },
    });
    expect(weightOps(dna, "body", 400)).toEqual([]);
  });

  it("balanced type is the middle, and air moves all three together", () => {
    for (const size of [12, 16, 40, 120]) {
      expect(airOf(size, balanced(size).lineHeight)).toBe(50);
      const now = { size, lineHeight: balanced(size).lineHeight, weight: 500 };
      const weights = [300, 400, 500, 600, 700];
      const tight = withAir(now, 0, weights);
      const airy = withAir(now, 100, weights);
      expect(tight.lineHeight).toBeLessThan(airy.lineHeight);
      expect(tight.letterSpacing).toBeLessThan(airy.letterSpacing);
      expect([tight.fontWeight, airy.fontWeight]).toEqual([600, 400]);
      expect(airOf(size, airy.lineHeight)).toBeGreaterThan(97);
    }
    expect(nearestWeight([400], 900)).toBe(400);
    expect(looksFor(dna, 40)).toHaveLength(6);
  });
});

describe("an exact weight", () => {
  it("goes when a named one is chosen, and the other axes stay", () => {
    const bold = { set: { fontWeight: 600 } };
    expect(withoutExactWeight(bold, { wght: 640 })).toEqual({ ...bold, unset: ["fontAxes"] });
    expect(withoutExactWeight(bold, { wght: 640, wdth: 90 })).toEqual({
      set: { fontWeight: 600, fontAxes: { wdth: 90 } },
    });
    expect(withoutExactWeight(bold, { wdth: 90 })).toBe(bold);
    const slider = { set: { fontWeight: 600, fontAxes: { wght: 610 } } };
    expect(withoutExactWeight(slider, { wght: 640 })).toBe(slider);
  });
});
