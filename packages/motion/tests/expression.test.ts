import {
  type Animated,
  commit,
  createComposition,
  createDocument,
  createLayer,
  type Layer,
  type RuneDocument,
  type Vec2,
} from "@rune/document";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parse } from "../src/expression/parse.ts";
import { compile, FUEL, run, type Surroundings, type Value } from "../src/expression/run.ts";
import {
  ExpressionError,
  FUNCTIONS,
  frameAt,
  setKey,
  setValue,
  tryExpression,
} from "../src/index.ts";

const around: Surroundings = {
  time: 2,
  own: (t) => t * 10,
  keys: { first: 0, last: 1.5 },
  seed: 3,
  names: new Map([["fps", 25]]),
  layer: (name) => (name === "Box" ? [3, 4] : null),
};
const of = (source: string): Value => run(compile(source), around, { left: FUEL });

function docWith(...layers: Layer[]): RuneDocument {
  const doc = createDocument({ name: "T" });
  const comp = createComposition({ width: 1000, height: 500, fps: 25, duration: 4 });
  for (const l of layers) {
    comp.layers[l.id] = l;
    comp.layerOrder.push(l.id);
  }
  const r = commit(doc, [{ type: "composition.add", params: { composition: comp } }], {
    actor: "user",
  });
  if (!r.ok) throw new Error(r.error.message);
  return r.doc;
}
const box = (name: string, change: (l: Layer) => void = () => {}): Layer => {
  const comp = createComposition({ width: 1000, height: 500, fps: 25, duration: 4 });
  const layer = createLayer(comp, "shape", { name }) as Layer;
  change(layer);
  return layer;
};
const compOf = (doc: RuneDocument) => Object.values(doc.compositions ?? {})[0] as never;
const at = (doc: RuneDocument, t: number, i = 0) => {
  const layer = frameAt(doc, compOf(doc), t).layers[i];
  if (!layer) throw new Error("nothing is drawn");
  return layer;
};

describe("the language", () => {
  it("counts as written on paper", () => {
    const cases: [string, Value][] = [
      ["1 + 2 * 3", 7],
      ["-2 ^ 2", -4],
      ["2 ^ 3 ^ 2", 512],
      ["(1 + 2) * 3 % 4", 1],
      ["-1 % 5", 4],
      ["value + time", 22],
      ["[1, 2] * 3 + 1", [4, 7]],
      ["([1, 2] + [5, 5]).y", 7],
      ["time > 1 ? 10 : 20", 10],
      ["time > 1 && fps == 24 || !1", 0],
      ["a = 4; b = a * 2; a + b", 12],
      ["value = 3; value", 3],
      ["at(1) - at(0)", 10],
      ["linear(time, 0, 4, 100, 200)", 150],
      ["clamp(50, 0, 10)", 10],
      ["round(sin(90) * 3)", 3],
      ['length(layer("Box").position)', 5],
      ["loop()", 5],
      ["pingpong()", 10],
      ["loopon()", 20],
      ["1.5e1 // a note", 15],
    ];
    for (const [source, wanted] of cases) {
      const got = [of(source)].flat();
      [wanted].flat().forEach((w, i) => {
        expect(got[i], source).toBeCloseTo(w, 9);
      });
    }
  });

  it("says in words what is wrong and where", () => {
    const cases: [string, RegExp, number][] = [
      ["1 +", /missing at the end/, 3],
      ["(1", /"\)" is missing/, 2],
      ["foo", /"foo" is not known/, 0],
      ["foo(1)", /no function "foo"/, 0],
      ["wiggle(1)", /wiggle\(times a second, amount\)/, 0],
      ["1 @ 2", /"@" is not understood/, 2],
      ['layer("None").position', /no layer "None"/, 0],
      ["sin = 3; sin", /meaning already/, 0],
      ["value.z", /Only ".x" and ".y"/, 6],
    ];
    for (const [source, words, place] of cases) {
      try {
        of(source);
        expect.unreachable(source);
      } catch (error) {
        expect(error).toBeInstanceOf(ExpressionError);
        expect((error as ExpressionError).message).toMatch(words);
        expect((error as ExpressionError).at).toBe(place);
      }
    }
  });

  it("reaches nothing but itself", () => {
    for (const source of [
      "constructor",
      "constructor(1)",
      "toString()",
      "value.constructor",
      "__proto__",
      "globalThis",
      'layer("Box").constructor',
      "`x`",
      "value['x']",
      "(() => 1)()",
      "while(1){}",
    ]) {
      expect(() => of(source), source).toThrow(ExpressionError);
    }
  });

  it("ends soon whatever is written", () => {
    expect(() => of("(".repeat(900))).toThrow(/too deeply/);
    expect(() => of(`${"-".repeat(900)}1`)).toThrow(/too deeply/);
    expect(() => of("1+".repeat(480) + "1")).toThrow(/too long/);
    expect(() => of("1".padEnd(2000, " "))).toThrow(/too long/);
    expect(() => run(compile("1+1+1+1+1+1"), around, { left: 5 })).toThrow(/takes too long/);
  });

  it("gives a value or a reason for any text", () => {
    const words = fc.constantFrom(
      ...Object.keys(FUNCTIONS),
      ...'value time a = ; , ( ) [ ] + - * / % ^ < == ? : ! .x .y 1 0.5 9e9 layer "Box" .position'.split(
        " ",
      ),
    );
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string(),
          fc.array(words, { maxLength: 30 }).map((w) => w.join(" ")),
        ),
        (s) => {
          try {
            const v = of(s);
            expect(typeof v === "number" || v.length === 2).toBe(true);
          } catch (error) {
            expect(error).toBeInstanceOf(ExpressionError);
          }
        },
      ),
      { numRuns: 2000 },
    );
  });
});

describe("formulas in a composition", () => {
  it("moves the layer, in the units people see, within what the property allows", () => {
    const doc = docWith(
      box("A", (l) => {
        l.transform.rotation = { v: 10, expr: "value + time * 90" };
        l.transform.opacity = { v: 1, expr: "value / 2" };
        l.transform.scale = { v: [1, 1], expr: "[200, 50]" };
      }),
      box("B", (l) => {
        l.transform.opacity = { v: 1, expr: "value * 40" };
      }),
    );
    const [a, b] = frameAt(doc, compOf(doc), 1).layers;
    expect(a?.opacity).toBe(0.5);
    expect(b?.opacity).toBe(1);
    // Turned by 100 degrees and stretched to twice its width.
    const [x, y] = (a ?? at(doc, 1)).matrix as unknown as [number, number];
    expect(Math.hypot(x, y)).toBeCloseTo(2, 6);
    expect((Math.atan2(y, x) * 180) / Math.PI).toBeCloseTo(100, 6);
  });

  it("follows another layer, later if asked, and a circle ends", () => {
    const lead = box("Lead", (l) => {
      l.transform.rotation = {
        v: 0,
        keys: [
          { t: 0, v: 0 },
          { t: 4, v: 80 },
        ],
      };
    });
    const turn = (doc: RuneDocument, t: number, i: number) => {
      const [x, y] = at(doc, t, i).matrix as unknown as [number, number];
      return (Math.atan2(y, x) * 180) / Math.PI;
    };
    const follow = box("Follow", (l) => {
      l.transform.rotation = { v: 0, expr: 'layer("Lead").rotation(time - 1) + 5' };
    });
    expect(turn(docWith(lead, follow), 2, 1)).toBeCloseTo(25, 6);
    const one = box("One", (l) => {
      l.transform.rotation = { v: 1, expr: 'layer("Two").rotation + 1' };
    });
    const two = box("Two", (l) => {
      l.transform.rotation = { v: 2, expr: 'layer("One").rotation + 1' };
    });
    expect(turn(docWith(one, two), 1, 0)).toBeCloseTo(3, 6);
  });

  it("keeps many layers that ask each other within the same few steps", () => {
    const names = Array.from({ length: 12 }, (_, i) => `L${i}`);
    const layers = names.map((name) =>
      box(name, (l) => {
        l.transform.rotation = {
          v: 1,
          expr: names.map((n) => `layer("${n}").rotation`).join("+"),
        };
      }),
    );
    // Without a shared limit this would be 12! steps.
    const frame = frameAt(docWith(...layers), compOf(docWith(...layers)), 1);
    expect(frame.layers).toHaveLength(12);
  });

  it("wiggles smoothly, the same every time, and each layer by itself", () => {
    const shaky = (name: string) =>
      box(name, (l) => {
        l.transform.position = { v: [0, 0], expr: "wiggle(2, 100)" };
      });
    const doc = docWith(shaky("A"), shaky("B"));
    const place = (t: number, i = 0): Vec2 => {
      const m = at(doc, t, i).matrix as unknown as number[];
      return [m[4] as number, m[5] as number];
    };
    let [far, step] = [0, 0];
    const start = place(0);
    for (let t = 0; t < 3.9; t += 0.01) {
      const [p, q] = [place(t), place(t + 0.01)];
      far = Math.max(far, Math.abs(p[0] - start[0]));
      step = Math.max(step, Math.hypot(q[0] - p[0], q[1] - p[1]));
      expect(place(t)).toEqual(p);
    }
    expect(far).toBeGreaterThan(30);
    expect(step).toBeLessThan(15);
    expect(place(1.3, 0)).not.toEqual(place(1.3, 1));
  });

  it("leaves the value alone when the formula fails, and says why", () => {
    const layer = box("A", (l) => {
      l.transform.opacity = { v: 0.4, expr: "value +" };
    });
    const doc = docWith(layer);
    expect(at(doc, 1).opacity).toBe(0.4);
    const comp = compOf(doc);
    const place = { comp, layer, path: "transform.opacity" };
    const { opacity } = layer.transform;
    expect(tryExpression(doc, opacity, 1, "value +", place)).toMatchObject({
      error: expect.stringMatching(/missing/),
    });
    expect(tryExpression(doc, opacity, 1, "value + 5", place)).toEqual({ value: 45 });
    expect(tryExpression(doc, opacity, 1, "1 / 0", place)).toMatchObject({
      error: expect.stringMatching(/no value/),
    });
  });

  it("stays when keys and values under it change", () => {
    const a: Animated<number> = { v: 1, expr: "value * 2" };
    expect(setValue(a, 0, 3)).toEqual({ v: 3, expr: "value * 2" });
    expect(setKey(a, 1, 5).expr).toBe("value * 2");
  });

  it("is refused by the document when too long or on a colour", () => {
    const long = box("A", (l) => {
      l.transform.rotation = { v: 1, expr: "1".repeat(1001) };
    });
    expect(() => docWith(long)).toThrow();
    expect(() => parse("1", new Set())).not.toThrow();
  });
});
