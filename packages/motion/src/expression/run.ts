import type { Vec2 } from "@rune/document";
import { ease } from "../easing.ts";
import { hash, noise } from "../noise.ts";
import { ExpressionError, type Node, type Program, parse } from "./parse.ts";

export type Value = number | Vec2;

/** What a formula can see. */
export interface Surroundings {
  time: number;
  /** The property itself without its formula, at any time. */
  own(t: number): Value;
  /** First and last key, or null without two. */
  keys: { first: number; last: number } | null;
  /** Fixed for the layer and property, so that each moves in its own way. */
  seed: number;
  /** Plain numbers by name: fps, width, start and so on. */
  names: ReadonlyMap<string, number>;
  /** A property of another layer; null when there is no such layer. */
  layer(name: string, prop: string, t: number): Value | null;
}

/** Steps all formulas behind one value may take together, other layers' included. */
export const FUEL = 4000;
export interface Tank {
  left: number;
}

const both = (a: Value, b: Value, f: (a: number, b: number) => number): Value => {
  if (typeof a === "number") {
    return typeof b === "number" ? f(a, b) : [f(a, b[0]), f(a, b[1])];
  }
  return typeof b === "number" ? [f(a[0], b), f(a[1], b)] : [f(a[0], b[0]), f(a[1], b[1])];
};
const one = (a: Value, f: (a: number) => number): Value =>
  typeof a === "number" ? f(a) : [f(a[0]), f(a[1])];
const size = (a: Value) => (typeof a === "number" ? Math.abs(a) : Math.hypot(a[0], a[1]));
const rad = Math.PI / 180;
/** The sign of the second, as for angles and clocks: mod(-1, 5) is 4. */
const mod = (a: number, b: number) => a - b * Math.floor(a / b);
const share = (t: number, a: number, b: number) =>
  a === b ? (t < a ? 0 : 1) : Math.min(1, Math.max(0, (t - a) / (b - a)));

type Run = (args: Value[], s: Surroundings) => Value;
interface Fn {
  /** Fewest and most arguments. */
  takes: readonly [number, number];
  /** How it is written, for the list in the editor. */
  hint: string;
  run: Run;
}
const maths = (hint: string, f: (a: number) => number): Fn => ({
  takes: [1, 1],
  hint,
  run: ([a = 0]) => one(a, f),
});
const between = (hint: string, curve: (k: number) => number): Fn => ({
  takes: [5, 5],
  hint,
  run: ([t = 0, a = 0, b = 1, from = 0, to = 1]) => {
    const k = curve(share(size1(t), size1(a), size1(b)));
    return both(
      from,
      both(to, from, (p, q) => (p - q) * k),
      (p, q) => p + q,
    );
  },
});
const size1 = (v: Value) => (typeof v === "number" ? v : v[0]);
const wrapped = (s: Surroundings, how: (turn: number, k: number, length: number) => number) => {
  if (!s.keys || s.time <= s.keys.last) return s.time;
  const { first, last } = s.keys;
  const x = (s.time - first) / (last - first);
  return first + how(Math.floor(x), x - Math.floor(x), last - first);
};

export const FUNCTIONS: Readonly<Record<string, Fn>> = {
  wiggle: {
    takes: [2, 3],
    hint: "wiggle(times a second, amount)",
    run: ([rate = 1, amount = 1, seed = 0], s) => {
      const at = s.time * size1(rate);
      const row = s.seed + size1(seed) * 7919;
      // A second, finer movement on top keeps it from looking like a machine's.
      const shake = (k: number) => (noise(at, k, row) + 0.5 * noise(at * 2, k + 2, row)) / 1.2;
      const own = s.own(s.time);
      const by: Value = typeof own === "number" ? shake(0) : [shake(0), shake(1)];
      return both(
        own,
        both(by, amount, (a, b) => a * b),
        (a, b) => a + b,
      );
    },
  },
  loop: {
    takes: [0, 0],
    hint: "loop()",
    run: (_, s) => s.own(wrapped(s, (_turn, k, length) => k * length)),
  },
  pingpong: {
    takes: [0, 0],
    hint: "pingpong()",
    run: (_, s) => s.own(wrapped(s, (turn, k, length) => (turn % 2 ? 1 - k : k) * length)),
  },
  loopon: {
    takes: [0, 0],
    hint: "loopon()",
    run: (_, s) => {
      const { keys } = s;
      if (!keys || s.time <= keys.last) return s.own(s.time);
      const turn = Math.floor((s.time - keys.first) / (keys.last - keys.first));
      const gain = both(s.own(keys.last), s.own(keys.first), (a, b) => (a - b) * turn);
      return both(s.own(wrapped(s, (_t, k, length) => k * length)), gain, (a, b) => a + b);
    },
  },
  at: { takes: [1, 1], hint: "at(time)", run: ([t = 0], s) => s.own(size1(t)) },
  linear: between("linear(time, 0, 2, from, to)", (k) => k),
  ease: between("ease(time, 0, 2, from, to)", (k) => ease([0.33, 0], [0.67, 1], k)),
  random: {
    takes: [0, 1],
    hint: "random(seed)",
    run: ([a = 0], s) => hash(Math.round(size1(a) * 1000), s.seed, 11),
  },
  noise: {
    takes: [1, 2],
    hint: "noise(time)",
    run: ([x = 0, k = 0]) => noise(size1(x), Math.round(size1(k))),
  },
  clamp: {
    takes: [3, 3],
    hint: "clamp(value, 0, 100)",
    run: ([v = 0, lo = 0, hi = 1]) => both(both(v, lo, Math.max), hi, Math.min),
  },
  min: { takes: [2, 2], hint: "min(a, b)", run: ([a = 0, b = 0]) => both(a, b, Math.min) },
  max: { takes: [2, 2], hint: "max(a, b)", run: ([a = 0, b = 0]) => both(a, b, Math.max) },
  mod: { takes: [2, 2], hint: "mod(a, b)", run: ([a = 0, b = 1]) => both(a, b, mod) },
  length: {
    takes: [1, 2],
    hint: "length(a, b)",
    run: ([a = 0, b = 0]) => size(both(a, b, (x, y) => x - y)),
  },
  sin: maths("sin(degrees)", (a) => Math.sin(a * rad)),
  cos: maths("cos(degrees)", (a) => Math.cos(a * rad)),
  tan: maths("tan(degrees)", (a) => Math.tan(a * rad)),
  angle: {
    takes: [1, 2],
    hint: "angle(from, to)",
    run: ([a = 0, b]) => {
      const [x, y] = b === undefined ? pair(a) : (both(pair(b), pair(a), (p, q) => p - q) as Vec2);
      return Math.atan2(y, x) / rad;
    },
  },
  abs: maths("abs(value)", Math.abs),
  floor: maths("floor(value)", Math.floor),
  ceil: maths("ceil(value)", Math.ceil),
  round: maths("round(value)", Math.round),
  sign: maths("sign(value)", Math.sign),
  sqrt: maths("sqrt(value)", Math.sqrt),
  exp: maths("exp(value)", Math.exp),
  log: maths("log(value)", Math.log),
};
const pair = (v: Value): Vec2 => (typeof v === "number" ? [v, v] : v);
const NAMES: ReadonlySet<string> = new Set(Object.keys(FUNCTIONS));

const OPERATORS: Readonly<Record<string, (a: number, b: number) => number>> = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => a / b,
  "%": mod,
  "^": (a, b) => a ** b,
  "<": (a, b) => Number(a < b),
  ">": (a, b) => Number(a > b),
  "<=": (a, b) => Number(a <= b),
  ">=": (a, b) => Number(a >= b),
  "==": (a, b) => Number(Math.abs(a - b) < 1e-9),
  "!=": (a, b) => Number(Math.abs(a - b) >= 1e-9),
};

/** Formulas read before; the same one runs for every frame. */
const cache = new Map<string, Program | ExpressionError>();

export function compile(source: string): Program {
  let kept = cache.get(source);
  if (!kept) {
    try {
      kept = parse(source, NAMES);
    } catch (error) {
      if (!(error instanceof ExpressionError)) throw error;
      kept = error;
    }
    if (cache.size >= 500) cache.delete(cache.keys().next().value as string);
    cache.set(source, kept);
  }
  if (kept instanceof ExpressionError) throw kept;
  return kept;
}

/** Works a formula out. Throws `ExpressionError` with a reason in words. */
export function run({ lets, result }: Program, s: Surroundings, tank: Tank): Value {
  const own = new Map<string, Value>();
  const go = (n: Node): Value => {
    if (--tank.left < 0) throw new ExpressionError("The expression takes too long", 0);
    switch (n.kind) {
      case "number":
        return n.value;
      case "name": {
        if (n.name === "value") return own.get("value") ?? s.own(s.time);
        const v = own.get(n.name) ?? (n.name === "time" ? s.time : s.names.get(n.name));
        if (v === undefined) throw new ExpressionError(`"${n.name}" is not known`, n.at);
        return v;
      }
      case "pair":
        return [size1(go(n.x)), size1(go(n.y))];
      case "minus":
        return one(go(n.of), (a) => -a);
      case "not":
        return size(go(n.of)) ? 0 : 1;
      case "choose":
        return size(go(n.when)) ? go(n.then) : go(n.other);
      case "member":
        return pair(go(n.of))[n.name === "x" ? 0 : 1];
      case "binary": {
        if (n.op === "&&") return size(go(n.a)) && size(go(n.b)) ? 1 : 0;
        if (n.op === "||") return size(go(n.a)) || size(go(n.b)) ? 1 : 0;
        return both(go(n.a), go(n.b), OPERATORS[n.op] as (a: number, b: number) => number);
      }
      case "call": {
        const f = FUNCTIONS[n.name] as Fn;
        const [least, most] = f.takes;
        if (n.args.length < least || n.args.length > most) {
          throw new ExpressionError(`It is written ${f.hint}`, n.at);
        }
        return f.run(n.args.map(go), s);
      }
      case "layer": {
        const v = s.layer(n.layer, n.prop, n.time ? size1(go(n.time)) : s.time);
        if (v === null) throw new ExpressionError(`There is no layer "${n.layer}"`, n.at);
        return v;
      }
    }
  };
  for (const { name, value } of lets) own.set(name, go(value));
  return go(result);
}
