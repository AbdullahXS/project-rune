/** Handles of a selected entity, and what dragging each of them does. */
import type { DraftEntity, Drafting } from "@rune/document";
import {
  add,
  anchorAt,
  anchorsOf,
  bulgeOf,
  deg,
  dist,
  dot,
  isShape,
  left,
  measured,
  type P,
  type PolyPoint,
  piecesOf,
  segAt,
  segEnd,
  segStart,
  segTangent,
  sideOf,
  sub,
  turn,
} from "@rune/drafting";
import { arcThrough, dimensionFor } from "./tools.ts";

export interface Grip {
  id: string;
  p: P;
  /** Moves the whole entity. */
  whole?: true;
}
const pt = (p: P): [number, number] => [p[0], p[1]];

/** A coastline has thousands of points; more handles than this cover the shape. */
const MOST = 400;

export function gripsOf(d: Drafting, e: DraftEntity): Grip[] {
  const all = d.entities;
  if (isShape(e)) {
    return anchorsOf(e)
      .slice(0, MOST)
      .map(({ a, p, kind }) => ({
        id:
          "v" in a
            ? `v${a.v}`
            : "m" in a
              ? `m${a.m}`
              : "q" in a
                ? `q${a.q}`
                : "at" in a
                  ? a.at
                  : "",
        p,
        ...((kind === "centre" || (kind === "mid" && e.type === "line")) && {
          whole: true as const,
        }),
      }));
  }
  switch (e.type) {
    case "dimension": {
      const m = measured(all, e);
      return m ? [{ id: "off", p: [(m.p[0] + m.q[0]) / 2, (m.p[1] + m.q[1]) / 2] }] : [];
    }
    case "angle": {
      const [c, a, b] = [e.corner, e.from, e.to].map((x) => anchorAt(all, x));
      if (!c || !a || !b) return [];
      const from = Math.atan2(a[1] - c[1], a[0] - c[0]);
      const mid = from + turn(Math.atan2(b[1] - c[1], b[0] - c[0]) - from) / 2;
      return [{ id: "off", p: [c[0] + Math.cos(mid) * e.off, c[1] + Math.sin(mid) * e.off] }];
    }
    case "radius": {
      const s = sideOf(all, e.of);
      const a = (e.turn * Math.PI) / 180;
      return s?.k === "a"
        ? [{ id: "off", p: [s.c[0] + Math.cos(a) * e.off, s.c[1] + Math.sin(a) * e.off] }]
        : [];
    }
    case "leader": {
      const tip = anchorAt(all, e.to);
      return tip ? [{ id: "by", p: add(tip, e.by) }] : [];
    }
    default:
      return [];
  }
}

/** Entities that are placed by one point; dragging them anywhere moves that point. */
export const isPlaced = (e: DraftEntity): boolean =>
  ["dimension", "angle", "radius", "leader", "reading"].includes(e.type);

/** The entity with one handle at a new place. */
export function dragged(d: Drafting, e: DraftEntity, grip: string, to: P, from: P): DraftEntity {
  const all = d.entities;
  switch (e.type) {
    case "line":
      return grip === "a" ? { ...e, a: pt(to) } : grip === "b" ? { ...e, b: pt(to) } : e;
    case "circle":
      return grip.startsWith("q") ? { ...e, r: Math.max(1e-6, dist(e.c, to)) } : e;
    case "arc": {
      const s = piecesOf(e)[0];
      if (!s) return e;
      const [a, b, m] = [segStart(s), segEnd(s), segAt(s, 0.5)];
      const next =
        grip === "a"
          ? arcThrough(to, b, m)
          : grip === "b"
            ? arcThrough(a, to, m)
            : arcThrough(a, b, to);
      return next?.type === "arc" ? { ...e, ...next, type: "arc" } : e;
    }
    case "polyline": {
      const k = Number(grip.slice(1));
      const points = [...e.points];
      const put = (i: number, p: P) => {
        const old = points[i] as PolyPoint;
        points[i] = old[2] === undefined ? pt(p) : [p[0], p[1], old[2]];
      };
      if (grip.startsWith("v")) {
        put(k, to);
        return { ...e, points };
      }
      const s = piecesOf(e)[k];
      if (!s) return e;
      if (s.k === "a") {
        const bent = arcThrough(segStart(s), segEnd(s), to);
        if (bent?.type !== "arc") return e;
        const sweep = turn(((bent.to - bent.from) * Math.PI) / 180);
        const p = points[k] as PolyPoint;
        // The same way round as the side it was dragged to.
        const over = dot(sub(to, segStart(s)), left(sub(segEnd(s), segStart(s)))) < 0;
        points[k] = [p[0], p[1], bulgeOf({ ...s, sweep: over ? sweep : -sweep })];
        return { ...e, points };
      }
      // A side moves square to itself, so a rectangle stays one.
      const n = left(segTangent(s, 0));
      const by = dot(sub(to, from), n);
      const j = (k + 1) % points.length;
      put(k, add(s.a, [n[0] * by, n[1] * by]));
      put(j, add(s.b, [n[0] * by, n[1] * by]));
      return { ...e, points };
    }
    case "text":
      return { ...e, at: pt(add(e.at, sub(to, from))) };
    case "dimension": {
      const next = dimensionFor(
        d,
        e,
        to,
        e.kind === "aligned" ? "aligned" : e.angle === 90 ? "upright" : "level",
      );
      if (!next) return e;
      if (e.angle === undefined || e.angle % 90 === 0) return { ...e, off: next.off };
      const a = anchorAt(all, e.from) as P;
      const r = (e.angle * Math.PI) / 180;
      return { ...e, off: dot(sub(to, a), [-Math.sin(r), Math.cos(r)]) };
    }
    case "angle": {
      const c = anchorAt(all, e.corner);
      return c ? { ...e, off: dist(to, c) } : e;
    }
    case "radius": {
      const s = sideOf(all, e.of);
      if (s?.k !== "a") return e;
      const v = sub(to, s.c);
      return {
        ...e,
        off: Math.hypot(v[0], v[1]),
        turn: Math.round(deg(turn(Math.atan2(v[1], v[0]))) * 10) / 10,
      };
    }
    case "leader": {
      const tip = anchorAt(all, e.to);
      return tip ? { ...e, by: pt(sub(to, tip)) } : e;
    }
    case "reading":
      return { ...e, by: pt(add(e.by, sub(to, from))) };
    default:
      return e;
  }
}
