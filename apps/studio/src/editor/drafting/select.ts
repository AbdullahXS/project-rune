/** Picking entities on the stage: one under the pointer, or all in a frame. */
import type { DraftEntity } from "@rune/document";
import {
  type Box,
  crossings,
  inside,
  overlaps,
  type P,
  segBox,
  textCorners,
  touches,
} from "@rune/drafting";
import type { DraftSession } from "./session.ts";

const locked = (session: DraftSession): Set<string> =>
  new Set(session.stored.layers.filter((l) => l.hidden || l.locked).map((l) => l.id));

/** Words and dimensions win over the lines beneath them; hatches come last. */
export function entityAt(session: DraftSession, p: P, reach: number): string | null {
  const { book } = session;
  const { entities, scale } = book.drafting;
  const no = locked(session);
  let area: string | null = null;
  let note: string | null = null;
  for (const [id, page] of book.pages) {
    const e = entities[id] as DraftEntity;
    const b = page.box;
    if (!b || no.has(e.layer)) continue;
    if (p[0] < b.x0 - reach || p[0] > b.x1 + reach || p[1] < b.y0 - reach || p[1] > b.y1 + reach)
      continue;
    if (e.type === "hatch") {
      const mark = page.picture.marks[0];
      const hit =
        mark?.k === "fill"
          ? inside(mark.region.flat(), p)
          : mark && touches(page.picture, p, reach, scale);
      if (hit) area = id;
    } else if (["line", "circle", "arc", "polyline"].includes(e.type)) continue;
    else if (touches(page.picture, p, reach, scale)) note = id;
  }
  if (note) return note;
  const shape = session.snapper.pick(p, reach);
  const e = shape && entities[shape.id];
  return e && !no.has(e.layer) ? e.id : area;
}

/** Whole entities in the frame; with `cut`, also those it only crosses. */
export function entitiesIn(session: DraftSession, frame: Box, cut: boolean): string[] {
  const { book } = session;
  const { entities, scale } = book.drafting;
  const no = locked(session);
  const out: string[] = [];
  for (const [id, { box, picture }] of book.pages) {
    const e = entities[id] as DraftEntity;
    if (!box || no.has(e.layer)) continue;
    const whole =
      box.x0 >= frame.x0 && box.x1 <= frame.x1 && box.y0 >= frame.y0 && box.y1 <= frame.y1;
    if (whole) out.push(id);
    else if (cut && overlaps(box, frame) && crossesFrame(picture.marks, frame, scale)) out.push(id);
  }
  return out;
}
function crossesFrame(
  marks: Parameters<typeof touches>[0]["marks"],
  f: Box,
  scale: number,
): boolean {
  const sides = (
    [
      [f.x0, f.y0, f.x1, f.y0],
      [f.x1, f.y0, f.x1, f.y1],
      [f.x1, f.y1, f.x0, f.y1],
      [f.x0, f.y1, f.x0, f.y0],
    ] as const
  ).map(([a, b, c, d]) => ({ k: "l", a: [a, b], b: [c, d] }) as const);
  return marks.some((m) => {
    if (m.k === "text") {
      return textCorners(m, scale).some(
        (p) => p[0] >= f.x0 && p[0] <= f.x1 && p[1] >= f.y0 && p[1] <= f.y1,
      );
    }
    const segs = m.k === "stroke" ? m.paths.flatMap((p) => p.segs) : m.region.flat();
    return segs.some((s) => {
      const b = segBox(s);
      if (!overlaps(b, f)) return false;
      if (b.x0 >= f.x0 && b.x1 <= f.x1 && b.y0 >= f.y0 && b.y1 <= f.y1) return true;
      return sides.some((side) => crossings(s, side).length > 0);
    });
  });
}
