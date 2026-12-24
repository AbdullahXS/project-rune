/** The transform under way: which corners its numbers amount to, and sending it to the worker. */
import { cornersOf, type Placing, type Point, patchOf, type Rect } from "@rune/raster/settings";
import type { Free, Session, Transforming } from "./session.ts";

type Four = [Point, Point, Point, Point];
export function freeCorners(from: Rect, f: Free): Four {
  const a = (f.angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  const mx = from.x + from.width / 2;
  const my = from.y + from.height / 2;
  return cornersOf(from).map(({ x, y }) => {
    const u = (x - mx) * f.sx;
    const v = (y - my) * f.sy;
    return { x: f.cx + u * cos - v * sin, y: f.cy + u * sin + v * cos };
  }) as Four;
}
export const still = (from: Rect): Free => ({
  cx: from.x + from.width / 2,
  cy: from.y + from.height / 2,
  sx: 1,
  sy: 1,
  angle: 0,
});
export const placingOf = (t: Transforming): Placing =>
  t.mode === "warp"
    ? { kind: "warp", from: t.from, points: t.points }
    : { kind: "corners", from: t.from, points: t.points as Four };

/** A turned-over or folded shape cannot be drawn in perspective. */
export function drawable(points: readonly Point[]): boolean {
  if (points.length !== 4) return true;
  const turns = points.map((p, i) => {
    const q = points[(i + 1) % 4] as Point;
    const r = points[(i + 2) % 4] as Point;
    return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x);
  });
  return turns.every((t) => t > 1) || turns.every((t) => t < -1);
}

export async function startTransform(session: Session): Promise<void> {
  const from = await session.client.call("placeStart", "Transform");
  const free = still(from);
  session.view.setState({
    transforming: { from, mode: "free", free, points: freeCorners(from, free) },
  });
}
export function changeTransform(session: Session, next: Transforming): void {
  if (next.mode !== "warp" && !drawable(next.points)) return;
  session.view.setState({ transforming: next });
  session.client.live("place", "place", placingOf(next));
}
export function changeFree(session: Session, patch: Partial<Free>): void {
  const now = session.view.getState().transforming;
  if (!now) return;
  const free = { ...now.free, ...patch };
  changeTransform(session, { ...now, free, points: freeCorners(now.from, free) });
}
export function changeMode(session: Session, mode: Transforming["mode"]): void {
  const now = session.view.getState().transforming;
  if (!now || now.mode === mode) return;
  if (mode === "free")
    changeTransform(session, { ...now, mode, points: freeCorners(now.from, now.free) });
  else if (mode === "perspective") {
    const p = now.points;
    const corners = now.mode === "warp" ? [p[0], p[3], p[15], p[12]] : p;
    changeTransform(session, { ...now, mode, points: corners as Point[] });
  } else changeTransform(session, { ...now, mode, points: patchOf(now.points as Four) });
}
export async function endTransform(session: Session, keep: boolean): Promise<void> {
  if (!session.view.getState().transforming) return;
  session.view.setState({ transforming: null });
  await session.client.rest();
  await session.client.call("placeEnd", keep);
}

// ── crop ─────────────────────────────────────────────────────────────────────
export function cropFor(width: number, height: number, ratio: number | null): Rect {
  if (!ratio) return { x: 0, y: 0, width, height };
  const w = Math.min(width, height * ratio);
  const h = w / ratio;
  return {
    x: Math.round((width - w) / 2),
    y: Math.round((height - h) / 2),
    width: Math.round(w),
    height: Math.round(h),
  };
}
/** The largest frame of the same shape that stays inside the picture when it is turned. */
export function levelled(width: number, height: number, ratio: number, degrees: number): Rect {
  const a = Math.abs((degrees * Math.PI) / 180);
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  // Half the frame's extent along both sides of the picture has to fit.
  const h = Math.min(width / (ratio * cos + sin), height / (ratio * sin + cos));
  const w = h * ratio;
  return {
    x: Math.round((width - w) / 2),
    y: Math.round((height - h) / 2),
    width: Math.floor(w),
    height: Math.floor(h),
  };
}
