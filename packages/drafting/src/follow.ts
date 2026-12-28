/**
 * Keeps dimensions, hatches and rules on the geometry they were made for. When a side is moved they
 * follow by themselves; when shapes are cut, joined or taken apart, the points they held on to get
 * new names, and those are found again here by where they were.
 */
import type { DraftAnchor, DraftEntity, Drafting, DraftRule, DraftSide } from "@rune/document";
import type { Change } from "./edit.ts";
import { crossings, dist, nearest, nearFor, type P, type Seg, segAt } from "./geom.ts";
import {
  anchorAt,
  anchorsOf,
  type Entities,
  isClosed,
  isShape,
  needs,
  piecesOf,
  type Shape,
  sideOf,
} from "./model.ts";
import { pointIn, regionOf } from "./region.ts";

export const applied = (all: Entities, c: Change): Entities => {
  const out = { ...all };
  for (const id of c.remove) delete out[id];
  for (const e of c.set) out[e.id] = e;
  return out;
};

/** Removes shapes with everything that was only about them. */
export function without(all: Entities, ids: Iterable<string>): Change {
  const gone = new Set(ids);
  for (const e of Object.values(all)) {
    const of = needs(e);
    const area = e.type === "hatch" || e.type === "reading";
    const lost = area
      ? of.length > 0 && of.every((id) => gone.has(id))
      : of.some((id) => gone.has(id));
    if (lost) gone.add(e.id);
  }
  // A hatch that keeps some of its outline forgets the rest.
  const set = Object.values(all).flatMap((e): DraftEntity[] =>
    (e.type === "hatch" || e.type === "reading") &&
    !gone.has(e.id) &&
    e.of.some((id) => gone.has(id))
      ? [{ ...e, of: e.of.filter((id) => !gone.has(id)) }]
      : [],
  );
  return { set, remove: [...gone].filter((id) => Object.hasOwn(all, id)) };
}

/** Rules whose shapes and sides are all still there. */
export function liveRules(all: Entities, rules: readonly DraftRule[] | undefined): DraftRule[] {
  const side = (s: DraftSide) => Boolean(sideOf(all, s));
  const point = (a: DraftAnchor) => anchorAt(all, a) !== null;
  return (rules ?? []).filter((r) => {
    if (r.kind === "joined") return point(r.a) && point(r.b);
    if (r.kind === "fixed") return point(r.a);
    return side(r.a) && (!("b" in r) || side(r.b));
  });
}

const sameCarrier = (s: Seg, o: Seg): boolean => {
  if (s.k === "l" && o.k === "l") {
    const near = nearFor(s.a) * 10;
    return nearest(s, o.a, true).d < near && nearest(s, o.b, true).d < near;
  }
  if (s.k !== "a" || o.k !== "a") return false;
  const near = nearFor(s.c) * 10;
  return dist(s.c, o.c) < near && Math.abs(s.r - o.r) < near;
};

/** After a cut, join or break-up: the same change, with all that held on to the shapes put right. */
export function settle(
  d: Pick<Drafting, "entities" | "rules">,
  c: Change,
): Change & { rules?: DraftRule[] } {
  const before = d.entities;
  const after = applied(before, c);
  const touched = new Set(
    [...c.remove, ...c.set.map((e) => e.id)].filter((id) => Object.hasOwn(before, id)),
  );
  const made = c.set.filter(isShape);

  const side = (old: DraftSide): DraftSide | null => {
    if (!touched.has(old.e)) return old;
    const was = sideOf(before, old);
    if (!was) return null;
    let best: DraftSide | null = null;
    let gap = Infinity;
    const middle = segAt(was, 0.5);
    for (const e of made) {
      piecesOf(e).forEach((s, i) => {
        if (!sameCarrier(was, s)) return;
        const away = nearest(s, middle).d;
        if (away >= gap) return;
        gap = away;
        best = e.type === "polyline" ? { e: e.id, s: i } : { e: e.id };
      });
    }
    return best;
  };

  const corner = (p: P): DraftAnchor | null => {
    const near = nearFor(p) * 10;
    const through: { ref: DraftSide; s: Seg }[] = [];
    for (const e of made) {
      piecesOf(e).forEach((s, i) => {
        if (nearest(s, p, true).d < near) {
          through.push({ ref: e.type === "polyline" ? { e: e.id, s: i } : { e: e.id }, s });
        }
      });
    }
    for (const [i, a] of through.entries()) {
      for (const b of through.slice(i + 1)) {
        if (crossings(a.s, b.s, "both").some((h) => dist(h.p, p) < near)) {
          return { x: [a.ref, b.ref], near: [p[0], p[1]] };
        }
      }
    }
    return null;
  };

  const anchor = (old: DraftAnchor): DraftAnchor => {
    if ("p" in old) return old;
    const names = "x" in old ? old.x.map((s) => s.e) : [old.e];
    if (!names.some((id) => touched.has(id))) return old;
    const was = anchorAt(before, old);
    if (!was) return old;
    if ("x" in old) {
      const [a, b] = [side(old.x[0]), side(old.x[1])];
      if (a && b) return { x: [a, b], near: [was[0], was[1]] };
    }
    const near = nearFor(was) * 10;
    let same: DraftAnchor | null = null;
    for (const e of made) {
      for (const a of anchorsOf(e)) {
        // An end is better than a middle that happens to be in the same place.
        if (dist(a.p, was) < near && (!same || a.kind === "end")) same = a.a;
      }
    }
    if (same) return same;
    const cross = corner(was);
    if (cross) return cross;
    return anchorAt(after, old) ? old : { p: [was[0], was[1]] };
  };

  const fresh = c.set.filter((e) => !Object.hasOwn(before, e.id)).map((e) => e.id);
  const set = [...c.set];
  const remove = [...c.remove];
  for (const e of Object.values(after)) {
    if (!needs(e).some((id) => touched.has(id)) || c.set.includes(e)) continue;
    switch (e.type) {
      case "dimension":
        set.push({ ...e, from: anchor(e.from), to: anchor(e.to) });
        break;
      case "angle":
        set.push({ ...e, corner: anchor(e.corner), from: anchor(e.from), to: anchor(e.to) });
        break;
      case "leader":
        set.push({ ...e, to: anchor(e.to) });
        break;
      case "radius": {
        const of = side(e.of);
        if (of) set.push({ ...e, of });
        else remove.push(e.id);
        break;
      }
      case "reading":
      case "hatch": {
        const all = [...new Set([...e.of, ...fresh])].filter((id) => isShape(after[id]));
        if (e.type === "reading" && e.kind === "length" && !e.seed) {
          // The length of one line stays that of the line.
          if (!after[e.of[0] as string]) remove.push(e.id);
          break;
        }
        const whole = all.every((id) => isClosed(after[id] as Shape));
        const old = regionOf(before, e.of, e.seed);
        const seed = e.seed ?? (whole && fresh.length === 0 ? undefined : old && pointIn(old));
        set.push({ ...e, of: all.slice(0, 500), ...(seed && { seed: [seed[0], seed[1]] }) });
        break;
      }
    }
  }
  if (!d.rules?.length) return { set, remove };
  const rules = d.rules.flatMap((r): DraftRule[] => {
    if (r.kind === "joined") return [{ ...r, a: anchor(r.a), b: anchor(r.b) }];
    if (r.kind === "fixed") return [{ ...r, a: anchor(r.a) }];
    const a = side(r.a);
    if (!a || (r.kind === "length" && touched.has(r.a.e))) return [];
    if (!("b" in r)) return [{ ...r, a }];
    const b = side(r.b);
    return b ? [{ ...r, a, b }] : [];
  });
  return { set, remove, rules: liveRules(applied(before, { set, remove }), rules) };
}

/** A hatch found by a point in a field goes along when its whole outline is moved. */
export function withSeeds(all: Entities, moved: ReadonlySet<string>): string[] {
  return Object.values(all).flatMap((e) =>
    (e.type === "hatch" || e.type === "reading") &&
    !moved.has(e.id) &&
    e.seed &&
    e.of.every((id) => moved.has(id))
      ? [e.id]
      : [],
  );
}
