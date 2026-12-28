/**
 * Elements that collide, are cut off or leave the safe area, judged from a measured layout. Pure:
 * the browser measures, this decides. Deliberate layering (text on a background, the members of a
 * group, parts of one component) is not a collision.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One element as it was laid out. */
export interface Placed {
  id: string;
  /** `solid` is anything else that paints over what is below it: a picture or a filled shape. */
  kind: "text" | "logo" | "solid";
  /** Where its words are, line by line; for a logo or a solid, its box. */
  rects: Rect[];
  /** Every element it lies in. */
  ancestors: string[];
  /** The frames and components among them: their members may be layered on purpose. */
  groups: string[];
  /** Put where it is by hand, not by the flow of the layout. */
  loose: boolean;
  rotated: boolean;
  /** Elements drawn on top of its words or shape, found by hit testing. */
  coveredBy?: string[] | undefined;
  /** What it may be drawn inside: the page, narrowed by every clipping element around it. */
  clip?: Rect | undefined;
  /** Its own box hides part of what it holds. */
  truncated?: boolean | undefined;
}

export interface Frame {
  width: number;
  height: number;
  /** Where text and logos belong. Only frames of a chosen size have one. */
  safe?: { text: Rect; logo: Rect } | undefined;
}

export type ArrangementKind = "overlap" | "covered" | "cut" | "unsafe";

export interface ArrangementFinding {
  kind: ArrangementKind;
  /** The element concerned first; for a collision, the other one second. */
  nodeIds: string[];
}

/** Lengths under this are rounding, not a problem. */
const SLACK = 2;
/** Of the smaller of two lines, how much must be shared before they count as colliding. */
const SHARE = 0.08;
/** A logo this large is a background, such as a watermark. */
const BACKGROUND_SHARE = 0.4;

const area = (r: Rect) => r.width * r.height;

function collide(a: Rect, b: Rect): boolean {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > SLACK && height > SLACK && width * height > SHARE * Math.min(area(a), area(b));
}

const inside = (r: Rect, outer: Rect, slack: number) =>
  r.x >= outer.x - slack &&
  r.y >= outer.y - slack &&
  r.x + r.width <= outer.x + outer.width + slack &&
  r.y + r.height <= outer.y + outer.height + slack;

/** One holds the other, or both are members of a group and at least one was placed by hand. */
export function layeredOnPurpose(a: Placed, b: Placed): boolean {
  if (a.ancestors.includes(b.id) || b.ancestors.includes(a.id)) return true;
  return (a.loose || b.loose) && a.groups.some((g) => b.groups.includes(g));
}

export function checkArrangement(elements: readonly Placed[], frame: Frame): ArrangementFinding[] {
  const found: ArrangementFinding[] = [];
  const byId = new Map(elements.map((e) => [e.id, e]));
  const background = (e: Placed) =>
    e.kind === "logo" &&
    e.rects.reduce((sum, r) => sum + area(r), 0) > BACKGROUND_SHARE * frame.width * frame.height;
  const content = elements.filter((e) => e.kind !== "solid" && !background(e) && e.rects.length);
  const paired = new Set<string>();
  const pair = (a: string, b: string) => [a, b].sort().join("\n");
  const page: Rect = { x: 0, y: 0, width: frame.width, height: frame.height };

  for (const [i, a] of content.entries()) {
    for (const b of content.slice(i + 1)) {
      // The box around something turned is larger than it, so boxes alone prove nothing.
      if (a.rotated || b.rotated || layeredOnPurpose(a, b)) continue;
      if (a.rects.some((r) => b.rects.some((s) => collide(r, s)))) {
        paired.add(pair(a.id, b.id));
        found.push({ kind: "overlap", nodeIds: [a.id, b.id] });
      }
    }
  }
  for (const element of content) {
    for (const over of element.coveredBy ?? []) {
      const other = byId.get(over);
      if (!other || layeredOnPurpose(element, other) || paired.has(pair(element.id, over)))
        continue;
      paired.add(pair(element.id, over));
      found.push({ kind: "covered", nodeIds: [element.id, over] });
    }
  }
  for (const element of content) {
    const clip = element.clip ?? page;
    if (element.truncated || element.rects.some((r) => !inside(r, clip, SLACK))) {
      found.push({ kind: "cut", nodeIds: [element.id] });
      continue;
    }
    const safe = element.kind === "text" ? frame.safe?.text : frame.safe?.logo;
    if (safe && element.rects.some((r) => !inside(r, safe, 1))) {
      found.push({ kind: "unsafe", nodeIds: [element.id] });
    }
  }
  return found;
}
