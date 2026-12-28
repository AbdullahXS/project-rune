/**
 * Keeps the rules of a drawing: parallel, square, equal, tangent, level, upright, fixed lengths,
 * joined ends.
 *
 * Every rule is a number that has to become zero. The solver takes Gauss-Newton steps of least
 * length: of all the ways to keep the rules it takes the one that moves the drawing least, so parts
 * no rule speaks of stay where they are, and a rule said twice does no harm. Rules
 * are put in the order in which they hang together and factored as a band, so a long chain costs
 * time by its length and not by its cube. Rules that contradict each other are found because no
 * step helps any more; then nothing is changed.
 */
import type { DraftAnchor, DraftEntity, DraftRule, DraftSide } from "@rune/document";
import { deg, dist, type P, rad } from "./geom.ts";
import { anchorAt, type Entities, isShape, piecesOf, type Shape, sideOf } from "./model.ts";

/** A number that remembers how it depends on the unknowns. */
interface Num {
  v: number;
  d: Map<number, number>;
}
const lin = (v: number, ...parts: [Num, number][]): Num => {
  const d = new Map<number, number>();
  for (const [n, k] of parts) {
    if (k !== 0) for (const [i, g] of n.d) d.set(i, (d.get(i) ?? 0) + g * k);
  }
  return { v, d };
};
const plus = (a: Num, b: Num) => lin(a.v + b.v, [a, 1], [b, 1]);
const minus = (a: Num, b: Num) => lin(a.v - b.v, [a, 1], [b, -1]);
const times = (a: Num, b: Num) => lin(a.v * b.v, [a, b.v], [b, a.v]);
const by = (a: Num, k: number) => lin(a.v * k, [a, k]);
const over = (a: Num, b: Num) => lin(a.v / b.v, [a, 1 / b.v], [b, -a.v / (b.v * b.v)]);
const root = (a: Num) => {
  const v = Math.sqrt(Math.max(a.v, 1e-300));
  return lin(v, [a, 0.5 / v]);
};
const less = (a: Num, k: number): Num => ({ v: a.v - k, d: a.d });
type Pt = [Num, Num];
const far = (a: Pt, b: Pt) => {
  const [x, y] = [minus(b[0], a[0]), minus(b[1], a[1])];
  return root(plus(times(x, x), times(y, y)));
};
interface Dir {
  x: Num;
  y: Num;
  l: Num;
}
const dirOf = ([a, b]: [Pt, Pt]): Dir => ({
  x: minus(b[0], a[0]),
  y: minus(b[1], a[1]),
  l: far(a, b),
});

/** The unknowns of a group of shapes, near 0 and about 1 in size whatever the drawing. */
class Unknowns {
  readonly x: number[] = [];
  private readonly first = new Map<string, number>();
  private readonly all: Entities;
  readonly o: P;
  readonly k: number;
  /** Shapes that stay exactly where they are. */
  private readonly held: ReadonlySet<string>;
  readonly ids: string[];

  constructor(all: Entities, ids: string[], held: ReadonlySet<string>) {
    this.all = all;
    this.held = held;
    this.ids = ids;
    const points = ids.flatMap((id) => corners(all[id] as Shape));
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const [x0, x1] = range(xs);
    const [y0, y1] = range(ys);
    this.o = [(x0 + x1) / 2, (y0 + y1) / 2];
    this.k = Math.max(x1 - x0, y1 - y0, 1e-6);
    for (const id of ids) {
      this.first.set(id, this.x.length);
      this.x.push(...this.numbers(all[id] as Shape));
    }
  }
  private numbers(e: Shape): number[] {
    const at = (p: P | readonly number[]) => [
      ((p[0] as number) - this.o[0]) / this.k,
      ((p[1] as number) - this.o[1]) / this.k,
    ];
    if (e.type === "line") return [...at(e.a), ...at(e.b)];
    if (e.type === "circle") return [...at(e.c), e.r / this.k];
    if (e.type === "arc") return [...at(e.c), e.r / this.k, rad(e.from), rad(e.to)];
    return e.points.flatMap(at);
  }
  private n(id: string, i: number): Num {
    const at = (this.first.get(id) as number) + i;
    return { v: this.x[at] as number, d: this.held.has(id) ? new Map() : new Map([[at, 1]]) };
  }
  private p(id: string, i: number): Pt {
    return [this.n(id, i), this.n(id, i + 1)];
  }
  /** Ends of a straight side. */
  ends(s: DraftSide): [Pt, Pt] | null {
    const e = this.all[s.e];
    if (e?.type === "line") return [this.p(s.e, 0), this.p(s.e, 2)];
    if (e?.type !== "polyline" || sideOf(this.all, s)?.k !== "l") return null;
    const i = s.s ?? 0;
    return [this.p(s.e, 2 * i), this.p(s.e, 2 * ((i + 1) % e.points.length))];
  }
  round(s: DraftSide): { c: Pt; r: Num } | null {
    const e = this.all[s.e];
    return e?.type === "circle" || e?.type === "arc"
      ? { c: this.p(s.e, 0), r: this.n(s.e, 2) }
      : null;
  }
  point(a: DraftAnchor): Pt | null {
    if ("p" in a)
      return [fixed((a.p[0] - this.o[0]) / this.k), fixed((a.p[1] - this.o[1]) / this.k)];
    if (!("e" in a)) return null;
    const e = this.all[a.e];
    if ("v" in a)
      return e?.type === "polyline" && a.v < e.points.length ? this.p(a.e, 2 * a.v) : null;
    if (!("at" in a)) return null;
    if (e?.type === "line" && a.at !== "centre") {
      const [p, q] = [this.p(a.e, 0), this.p(a.e, 2)];
      if (a.at === "a") return p;
      return a.at === "b" ? q : [by(plus(p[0], q[0]), 0.5), by(plus(p[1], q[1]), 0.5)];
    }
    if (e?.type !== "circle" && e?.type !== "arc") return null;
    const c = this.p(a.e, 0);
    if (a.at === "centre") return c;
    if (e.type !== "arc" || a.at === "mid") return null;
    const [r, t] = [this.n(a.e, 2), this.n(a.e, a.at === "a" ? 3 : 4)];
    const [cos, sin] = [Math.cos(t.v), Math.sin(t.v)];
    return [plus(c[0], times(r, lin(cos, [t, -sin]))), plus(c[1], times(r, lin(sin, [t, cos])))];
  }
  /** The shapes as they are now; only those that moved. */
  shapes(before: readonly number[]): DraftEntity[] {
    const out: DraftEntity[] = [];
    this.ids.forEach((id, i) => {
      const from = this.first.get(id) as number;
      const to = this.first.get(this.ids[i + 1] ?? "") ?? this.x.length;
      if (this.held.has(id)) return;
      let moved = false;
      for (let j = from; j < to; j++)
        if (Math.abs((this.x[j] as number) - (before[j] as number)) > 1e-13) moved = true;
      if (!moved) return;
      const e = this.all[id] as Shape;
      const v = (j: number) => this.x[from + j] as number;
      // A number that did not move keeps every digit it had.
      const at = (j: number, old: P | readonly number[]): [number, number] => {
        const same = (n: number) =>
          Math.abs((this.x[from + n] as number) - (before[from + n] as number)) <= 1e-13;
        return [
          same(j) ? (old[0] as number) : v(j) * this.k + this.o[0],
          same(j + 1) ? (old[1] as number) : v(j + 1) * this.k + this.o[1],
        ];
      };
      if (e.type === "line") out.push({ ...e, a: at(0, e.a), b: at(2, e.b) });
      else if (e.type === "circle") out.push({ ...e, c: at(0, e.c), r: Math.abs(v(2)) * this.k });
      else if (e.type === "arc") {
        out.push({
          ...e,
          c: at(0, e.c),
          r: Math.abs(v(2)) * this.k,
          from: turned(v(3)),
          to: turned(v(4)),
        });
      } else {
        out.push({
          ...e,
          points: e.points.map((p, j) => {
            const [x, y] = at(2 * j, p);
            return p[2] === undefined ? [x, y] : [x, y, p[2]];
          }),
        });
      }
    });
    return out;
  }
}
const fixed = (v: number): Num => ({ v, d: new Map() });
const turned = (a: number) => ((deg(a) % 360) + 360) % 360;
const range = (list: readonly number[]): [number, number] => {
  let [low, high] = [Infinity, -Infinity];
  for (const n of list) {
    low = Math.min(low, n);
    high = Math.max(high, n);
  }
  return [low, high];
};
const corners = (e: Shape): P[] =>
  e.type === "line"
    ? [e.a, e.b]
    : e.type === "polyline"
      ? e.points.map((p) => [p[0], p[1]] as P)
      : [
          [e.c[0] - e.r, e.c[1] - e.r],
          [e.c[0] + e.r, e.c[1] + e.r],
        ];

/** What of a rule is not kept yet. Which side a tangent is on is read from the start. */
type Law = () => Num[];
function lawOf(rule: DraftRule, u: Unknowns): Law | null {
  switch (rule.kind) {
    case "parallel":
    case "perpendicular": {
      const across = rule.kind === "parallel";
      return pairOf(rule, u, (a, b) => {
        const [s, o] = [dirOf(a), dirOf(b)];
        const top = across
          ? minus(times(s.x, o.y), times(s.y, o.x))
          : plus(times(s.x, o.x), times(s.y, o.y));
        return over(top, times(s.l, o.l));
      });
    }
    case "equal": {
      const size = (s: DraftSide) => {
        const ends = u.ends(s);
        return ends ? far(...ends) : (u.round(s)?.r ?? null);
      };
      const alike = Boolean(u.ends(rule.a)) === Boolean(u.ends(rule.b));
      return alike && size(rule.a) && size(rule.b)
        ? () => [minus(size(rule.a) as Num, size(rule.b) as Num)]
        : null;
    }
    case "level":
    case "upright": {
      const i = rule.kind === "level" ? 1 : 0;
      return u.ends(rule.a)
        ? () => {
            const [a, b] = u.ends(rule.a) as [Pt, Pt];
            return [minus(b[i], a[i])];
          }
        : null;
    }
    case "length":
      return u.ends(rule.a) || u.round(rule.a)
        ? () => {
            const ends = u.ends(rule.a);
            return [
              less(ends ? far(...ends) : (u.round(rule.a) as { r: Num }).r, rule.value / u.k),
            ];
          }
        : null;
    case "joined":
      return u.point(rule.a) && u.point(rule.b)
        ? () => {
            const [a, b] = [u.point(rule.a) as Pt, u.point(rule.b) as Pt];
            return [minus(a[0], b[0]), minus(a[1], b[1])];
          }
        : null;
    case "fixed":
      return u.point(rule.a)
        ? () => {
            const a = u.point(rule.a) as Pt;
            return [less(a[0], (rule.p[0] - u.o[0]) / u.k), less(a[1], (rule.p[1] - u.o[1]) / u.k)];
          }
        : null;
    case "tangent": {
      const [line, ring] = u.ends(rule.a) ? [rule.a, rule.b] : [rule.b, rule.a];
      if (u.ends(line)) {
        if (!u.round(ring)) return null;
        const off = () => {
          const { c, r } = u.round(ring) as { c: Pt; r: Num };
          const [a, b] = u.ends(line) as [Pt, Pt];
          const s = dirOf([a, b]);
          const top = minus(times(s.x, minus(c[1], a[1])), times(s.y, minus(c[0], a[0])));
          return { h: over(top, s.l), r };
        };
        const side = off().h.v < 0 ? -1 : 1;
        return () => {
          const { h, r } = off();
          return [minus(by(h, side), r)];
        };
      }
      const [a, b] = [u.round(rule.a), u.round(rule.b)];
      if (!a || !b) return null;
      const gap = far(a.c, b.c).v;
      const inner = Math.abs(gap - Math.abs(a.r.v - b.r.v)) < Math.abs(gap - a.r.v - b.r.v);
      const way = a.r.v >= b.r.v ? 1 : -1;
      return () => {
        const [s, o] = [u.round(rule.a) as { c: Pt; r: Num }, u.round(rule.b) as { c: Pt; r: Num }];
        return [minus(far(s.c, o.c), inner ? by(minus(s.r, o.r), way) : plus(s.r, o.r))];
      };
    }
  }
}
function pairOf(
  rule: { a: DraftSide; b: DraftSide },
  u: Unknowns,
  of: (a: [Pt, Pt], b: [Pt, Pt]) => Num,
): Law | null {
  return u.ends(rule.a) && u.ends(rule.b)
    ? () => [of(u.ends(rule.a) as [Pt, Pt], u.ends(rule.b) as [Pt, Pt])]
    : null;
}

/** Off by less than this share of the drawing's size counts as kept. */
const CLOSE = 1e-12;
const ROUNDS = 60;

const lengthOf = (rows: readonly Num[]) => Math.sqrt(rows.reduce((sum, n) => sum + n.v * n.v, 0));

/** Rules in an order in which those that share a shape stand close together. */
function inOrder(rows: readonly Num[]): number[] {
  const about = new Map<number, number[]>();
  rows.forEach((n, i) => {
    for (const j of n.d.keys()) {
      const list = about.get(j);
      if (list) list.push(i);
      else about.set(j, [i]);
    }
  });
  const beside = (i: number) =>
    [...(rows[i] as Num).d.keys()].flatMap((j) => about.get(j) as number[]);
  const walk = (from: number, seen: Set<number>): number[] => {
    const line = [from];
    seen.add(from);
    for (let k = 0; k < line.length; k++) {
      for (const i of beside(line[k] as number)) {
        if (!seen.has(i)) {
          seen.add(i);
          line.push(i);
        }
      }
    }
    return line;
  };
  const out: number[] = [];
  const done = new Set<number>();
  for (let i = 0; i < rows.length; i++) {
    if (done.has(i)) continue;
    // Begun at one end of a chain the rows stay closest to each other.
    out.push(...walk(walk(i, new Set(done)).at(-1) as number, done));
  }
  return out;
}

/**
 * The shortest step that would keep all rules if they were straight: Jᵀ (J Jᵀ + soft)⁻¹ r, by a
 * Cholesky factor that stores each row only from its first number on.
 */
function stepFor(
  list: readonly Num[],
  order: readonly number[],
  soft: number,
): Map<number, number> {
  const m = list.length;
  // Each rule is measured by its own strength, so that weak and strong ones count alike.
  const rows = order.map((i) => {
    const n = list[i] as Num;
    let sum = 0;
    for (const g of n.d.values()) sum += g * g;
    const k = sum > 0 ? 1 / Math.sqrt(sum) : 1;
    return { v: n.v * k, d: [...n.d].map(([j, g]) => [j, g * k] as const) };
  });
  const columns = new Map<number, [row: number, g: number][]>();
  const first: number[] = [];
  const low: Float64Array[] = [];
  rows.forEach((n, i) => {
    let from = i;
    for (const [j, g] of n.d) {
      const column = columns.get(j);
      if (column) {
        from = Math.min(from, column[0]?.[0] ?? i);
        column.push([i, g]);
      } else columns.set(j, [[i, g]]);
    }
    first.push(from);
    const row = new Float64Array(i - from + 1);
    for (const [j, g] of n.d) {
      for (const [k, h] of columns.get(j) ?? []) row[k - from] = (row[k - from] as number) + g * h;
    }
    row[i - from] = (row[i - from] as number) + soft;
    low.push(row);
  });
  const y = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const row = low[i] as Float64Array;
    const from = first[i] as number;
    let rest = (rows[i] as { v: number }).v;
    for (let j = from; j <= i; j++) {
      const other = low[j] as Float64Array;
      const start = first[j] as number;
      let sum = row[j - from] as number;
      for (let k = Math.max(from, start); k < j; k++) {
        sum -= (row[k - from] as number) * (other[k - start] as number);
      }
      if (j === i) row[j - from] = Math.sqrt(Math.max(sum, soft / 2));
      else {
        row[j - from] = sum / (other[j - start] as number);
        rest -= (row[j - from] as number) * (y[j] as number);
      }
    }
    y[i] = rest / (row[i - from] as number);
  }
  for (let i = m - 1; i >= 0; i--) {
    const row = low[i] as Float64Array;
    const from = first[i] as number;
    y[i] = (y[i] as number) / (row[i - from] as number);
    for (let j = from; j < i; j++)
      y[j] = (y[j] as number) - (row[j - from] as number) * (y[i] as number);
  }
  const out = new Map<number, number>();
  for (const [j, list] of columns)
    out.set(
      j,
      list.reduce((sum, [i, g]) => sum + g * (y[i] as number), 0),
    );
  return out;
}

function solveGroup(
  all: Entities,
  ids: string[],
  rules: readonly DraftRule[],
  held: ReadonlySet<string>,
): DraftEntity[] | null {
  const u = new Unknowns(all, ids, held);
  const before = [...u.x];
  const laws = rules.flatMap((r) => lawOf(r, u) ?? []);
  const look = () => laws.flatMap((f) => f());
  let rows = look();
  const order = inOrder(rows);
  let off = lengthOf(rows);
  const good = CLOSE * Math.sqrt(rows.length || 1);
  let soft = 1e-12;
  for (let round = 0; round < ROUNDS && off > good; round++) {
    const step = stepFor(rows, order, soft);
    const from = [...u.x];
    let took = false;
    for (let share = 1; share > 1e-4; share /= 2) {
      for (const [j, by] of step) u.x[j] = (from[j] as number) - share * by;
      const next = look();
      const now = lengthOf(next);
      if (now < off * (1 - 1e-4 * share)) {
        rows = next;
        off = now;
        took = true;
        break;
      }
    }
    if (took) soft = Math.max(1e-12, soft / 10);
    else {
      from.forEach((v, j) => {
        u.x[j] = v;
      });
      if (off <= good * 1e3 || soft > 1e-2) break;
      soft *= 100;
    }
  }
  // The last digits are lost to rounding; a billionth of the size is far below what is drawn.
  if (!(off <= 1e-9) || u.x.some((v) => !Number.isFinite(v))) return null;
  const made = u.shapes(before);
  // Rules can also be kept by a line without length; nobody means that.
  const gone = made.some((e) =>
    piecesOf(e).some((s) => (s.k === "l" ? dist(s.a, s.b) : s.r) < 1e-7 * u.k),
  );
  return gone ? null : made;
}

const namesIn = (r: DraftRule): string[] => {
  const of = (a: DraftAnchor) => ("e" in a ? [a.e] : "x" in a ? a.x.map((s) => s.e) : []);
  if (r.kind === "joined") return [...of(r.a), ...of(r.b)];
  if (r.kind === "fixed") return of(r.a);
  return "b" in r ? [r.a.e, r.b.e] : [r.a.e];
};
export const rulesAbout = (
  rules: readonly DraftRule[] | undefined,
  ids: ReadonlySet<string>,
): DraftRule[] => (rules ?? []).filter((r) => namesIn(r).some((id) => ids.has(id)));

/**
 * Shapes that have to move so that all rules hold after `touched` was changed. What the user put
 * somewhere stays there if that is possible; if not, it gives way as little as needed. Null when the
 * rules cannot all be kept.
 */
export function kept(
  all: Entities,
  rules: readonly DraftRule[] | undefined,
  touched: ReadonlySet<string>,
): DraftEntity[] | null {
  if (!rules?.length) return [];
  // Groups of shapes that rules tie together.
  const up = new Map<string, string>();
  const top = (id: string): string => {
    let at = id;
    while (up.get(at) !== undefined && up.get(at) !== at) at = up.get(at) as string;
    up.set(id, at);
    return at;
  };
  for (const r of rules) {
    const [first, ...rest] = namesIn(r);
    if (first) for (const id of [first, ...rest]) up.set(top(id), top(first));
  }
  const groups = new Map<string, { ids: Set<string>; rules: DraftRule[] }>();
  for (const r of rules) {
    const ids = namesIn(r);
    if (!ids[0] || !ids.every((id) => Object.hasOwn(all, id) && isShape(all[id]))) continue;
    const key = top(ids[0]);
    const group = groups.get(key) ?? { ids: new Set(), rules: [] };
    for (const id of ids) group.ids.add(id);
    group.rules.push(r);
    groups.set(key, group);
  }
  const out: DraftEntity[] = [];
  for (const g of groups.values()) {
    const ids = [...g.ids];
    if (!ids.some((id) => touched.has(id))) continue;
    const whole = ids.every((id) => touched.has(id));
    const moved =
      (whole
        ? null
        : solveGroup(all, ids, g.rules, new Set(ids.filter((id) => touched.has(id))))) ??
      solveGroup(all, ids, g.rules, new Set());
    if (!moved) return null;
    out.push(...moved);
  }
  return out;
}

export type RuleKind =
  "parallel" | "perpendicular" | "equal" | "tangent" | "level" | "upright" | "length" | "fixed";

/** Ends of lines and arcs that touch: they stay joined when a rule moves one of them. */
function joints(all: Entities, ids: ReadonlySet<string>): DraftRule[] {
  const ends = (e: DraftEntity): { a: DraftAnchor; p: P }[] => {
    if (e.type === "line" || e.type === "arc") {
      return (["a", "b"] as const).flatMap((at) => {
        const a: DraftAnchor = { e: e.id, at };
        const p = anchorAt(all, a);
        return p ? [{ a, p }] : [];
      });
    }
    if (e.type !== "polyline") return [];
    return e.points.map((p, v) => ({ a: { e: e.id, v }, p: [p[0], p[1]] as P }));
  };
  const others = Object.values(all).filter(isShape);
  const place = new Map<string, { a: DraftAnchor; p: P; id: string }[]>();
  // Ends that touch have the same place to a millionth of a millimetre, give or take one step.
  const cell = (p: P, i = 0, j = 0) =>
    `${Math.round(p[0] * 1e4) + i},${Math.round(p[1] * 1e4) + j}`;
  for (const e of others) {
    for (const x of ends(e)) {
      const key = cell(x.p);
      place.set(key, [...(place.get(key) ?? []), { ...x, id: e.id }]);
    }
  }
  const out: DraftRule[] = [];
  const seen = new Set(ids);
  const next = [...ids];
  // Along the whole chain, up to what is still a figure and not a plan.
  for (let id = next.pop(); id !== undefined && seen.size < 400; id = next.pop()) {
    const e = all[id];
    if (!isShape(e)) continue;
    for (const x of ends(e)) {
      for (const i of [-1, 0, 1]) {
        for (const j of [-1, 0, 1]) {
          for (const y of place.get(cell(x.p, i, j)) ?? []) {
            if (y.id === id || dist(x.p, y.p) > 1e-4) continue;
            if (!seen.has(y.id)) {
              seen.add(y.id);
              next.push(y.id);
            }
            out.push({ kind: "joined", a: x.a, b: y.a });
          }
        }
      }
    }
  }
  return out;
}

const keyOf = (r: DraftRule): string => {
  if (!("b" in r)) return JSON.stringify([r.kind, r.a]);
  return JSON.stringify([r.kind, ...[JSON.stringify(r.a), JSON.stringify(r.b)].sort()]);
};

/** Adds a rule to the chosen sides, and says which shapes move for it. */
export function withRule(
  all: Entities,
  rules: readonly DraftRule[] | undefined,
  kind: RuleKind,
  sides: readonly DraftSide[],
): { rules: DraftRule[]; set: DraftEntity[] } | { why: string } {
  const [first, ...rest] = sides;
  if (!first) return { why: "Select a line or a circle" };
  const straight = (s: DraftSide) => sideOf(all, s)?.k === "l";
  const round = (s: DraftSide) => ["circle", "arc"].includes(all[s.e]?.type ?? "");
  const made: DraftRule[] = [];
  if (kind === "level" || kind === "upright") {
    if (!sides.every(straight)) return { why: "This rule is for straight lines" };
    for (const a of sides) made.push({ kind, a });
  } else if (kind === "length") {
    for (const a of sides) {
      const s = sideOf(all, a);
      if (!s || !(straight(a) || round(a)))
        return { why: "This rule is for lines, circles and arcs" };
      made.push({ kind, a, value: s.k === "l" ? dist(s.a, s.b) : s.r });
    }
  } else if (kind === "fixed") {
    for (const { e } of sides) {
      const shape = all[e];
      const holds: DraftAnchor[] =
        shape?.type === "line"
          ? [
              { e, at: "a" },
              { e, at: "b" },
            ]
          : shape?.type === "polyline"
            ? shape.points.map((_, v) => ({ e, v }))
            : [{ e, at: "centre" }];
      for (const a of holds) {
        const p = anchorAt(all, a);
        if (p) made.push({ kind, a, p: [p[0], p[1]] });
      }
    }
  } else {
    if (rest.length === 0) return { why: "Select two shapes" };
    for (const b of rest) {
      const [s, o] = [straight(first), straight(b)];
      const fits =
        kind === "tangent"
          ? (s && round(b)) || (round(first) && (o || round(b)))
          : kind === "equal"
            ? (s && o) || (round(first) && round(b))
            : s && o;
      if (!fits) {
        return {
          why:
            kind === "tangent"
              ? "This rule needs a circle or an arc"
              : kind === "equal"
                ? "Both have to be lines, or both round"
                : "This rule is for straight lines",
        };
      }
      made.push({ kind, a: first, b });
    }
  }
  const ids = new Set(sides.map((s) => s.e));
  const known = new Set((rules ?? []).map(keyOf));
  const fresh = [...made, ...joints(all, ids)].filter((r) => {
    const key = keyOf(r);
    return !known.has(key) && known.add(key);
  });
  if (!fresh.some((r) => r.kind === kind)) return { why: "This rule is there already" };
  const next = [...(rules ?? []), ...fresh];
  if (next.length > 5000) return { why: "The drawing has too many rules" };
  // The first shape is what the others follow, if they can.
  const only = new Set(rest.length ? [first.e] : []);
  const set = (only.size && kept(all, next, only)) || kept(all, next, new Set([...ids]));
  return set ? { rules: next, set } : { why: "This contradicts the other rules" };
}
