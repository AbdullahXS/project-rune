/** Measurable design scores, each from 0 to 1 with the reason and the nodes concerned. */
import type { RuneDocument } from "@rune/document";
import { contrastRatio, hexToOklch } from "@rune/presets";
import { crossings } from "./legibility.ts";
import { type Box, colorOf, inkColor, type Measured, measure } from "./measure.ts";

export const METRICS = [
  "alignment",
  "spacing",
  "hierarchy",
  "contrast",
  "harmony",
  "balance",
  "overflow",
  "legibility",
  "collisions",
  "canvas",
  "responsive",
] as const;
export type Metric = (typeof METRICS)[number];

export interface Finding {
  score: number;
  reason: string;
  /** Node ids that pull the score down. */
  nodes: string[];
}

export interface Score {
  overall: number;
  metrics: Record<Metric, Finding>;
}

const WEIGHTS: Record<Metric, number> = {
  alignment: 0.13,
  spacing: 0.08,
  hierarchy: 0.12,
  contrast: 0.14,
  harmony: 0.08,
  balance: 0.06,
  overflow: 0.1,
  legibility: 0.12,
  collisions: 0.08,
  canvas: 0.04,
  responsive: 0.05,
};

/** Faults that spoil a design whatever else is right: they cap the total hardest. */
const HARD: readonly Metric[] = ["contrast", "overflow", "legibility", "collisions"];

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** A node id without the instance it is shown through. */
const own = (box: Box) => box.id.split("/")[0] as string;
const ids = (boxes: readonly Box[]) => [...new Set(boxes.map(own))].slice(0, 20);
const finding = (score: number, reason: string, nodes: readonly Box[] = []): Finding => ({
  score: Math.round(clamp(score) * 1000) / 1000,
  reason,
  nodes: ids(nodes),
});

const isContent = (b: Box) =>
  b.node.type !== "frame" && b.node.type !== "section" && b.node.type !== "divider";

function alignment(m: Measured): Finding {
  const items = m.boxes.filter((b) => isContent(b) && b.width < m.width * 0.95);
  if (items.length < 3) return finding(1, "Too few elements to misalign");
  const tolerance = Math.max(2, m.width * 0.005);
  const edges = (box: Box) => [box.x, box.x + box.width / 2, box.x + box.width];
  const inside = (box: Box, ancestor: number) => {
    for (let at = box.parent; at >= 0; at = m.boxes[at]!.parent) if (at === ancestor) return true;
    return false;
  };
  const lonely = items.filter((a) => {
    const mine = edges(a);
    // Centred on the canvas, mirrored margins, or a line shared with something beside it.
    if (Math.abs(mine[1]! - m.width / 2) <= tolerance) return false;
    const index = m.boxes.indexOf(a);
    return !m.boxes.some((other, i) => {
      if (other === a || inside(a, i) || inside(other, index)) return false;
      const theirs = edges(other);
      return (
        mine.some((edge, k) => Math.abs(theirs[k]! - edge) <= tolerance) ||
        Math.abs(mine[0]! - (m.width - theirs[2]!)) <= tolerance
      );
    });
  });
  const share = 1 - lonely.length / items.length;
  return finding(share, `${Math.round(share * 100)}% of elements share an edge or centre`, lonely);
}

function spacing(m: Measured): Finding {
  const gaps: { value: number; box: Box }[] = [];
  const siblings = new Map<number, Box[]>();
  for (const b of m.boxes) {
    if (b.style.position === "absolute" && !isContent(b) && b.node.type !== "frame") continue;
    const list = siblings.get(b.parent) ?? [];
    list.push(b);
    siblings.set(b.parent, list);
  }
  for (const list of siblings.values()) {
    const sorted = [...list].sort((a, b) => a.y - b.y || a.x - b.x);
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i]!;
      // The nearest neighbour below that shares some width.
      const next = sorted
        .slice(i + 1)
        .find((b) => b.y >= a.y + a.height - 1 && b.x < a.x + a.width && a.x < b.x + b.width);
      if (next) gaps.push({ value: next.y - a.y - a.height, box: next });
    }
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i]!;
      const right = sorted.find(
        (b) => b !== a && b.x >= a.x + a.width - 1 && b.y < a.y + a.height && a.y < b.y + b.height,
      );
      if (right) gaps.push({ value: right.x - a.x - a.width, box: right });
    }
  }
  // Where blocks start from the left edge: margins are spacing too.
  for (const b of m.boxes) {
    if (b.style.position === "absolute" && isContent(b)) gaps.push({ value: b.x, box: b });
    else if (b.style.position === "absolute" && b.node.type === "frame")
      gaps.push({ value: b.x, box: b });
  }
  if (gaps.length < 3) return finding(1, "Too few gaps to compare");
  const unit = Math.max(2, m.width * 0.006);
  const groups: { value: number; members: Box[] }[] = [];
  for (const g of [...gaps].sort((a, b) => a.value - b.value)) {
    const last = groups.at(-1);
    if (last && g.value - last.value <= Math.max(unit, last.value * 0.12)) last.members.push(g.box);
    else groups.push({ value: g.value, members: [g.box] });
  }
  groups.sort((a, b) => b.members.length - a.members.length);
  const common = groups.slice(0, 4).reduce((n, g) => n + g.members.length, 0);
  const share = common / gaps.length;
  return finding(
    share,
    `${Math.round(share * 100)}% of gaps use the four most common steps`,
    groups.slice(4).flatMap((g) => g.members),
  );
}

function hierarchy(m: Measured): Finding {
  const texts = m.boxes.filter((b) => b.text?.content.trim());
  if (texts.length < 2) return finding(1, "One piece of text");
  const sizes = texts.map((b) => b.text!.size).sort((a, b) => a - b);
  const levels: number[] = [];
  for (const s of sizes) if (!levels.length || s > levels.at(-1)! * 1.12) levels.push(s);
  // Of two texts neither is the middle one: they are held against each other.
  const middle = sizes.length === 2 ? sizes[0]! : sizes[Math.floor(sizes.length / 2)]!;
  const ratio = sizes.at(-1)! / middle;
  const contrast = clamp(0.3 + ((ratio - 1) / 0.8) * 0.7);
  const tidy = clamp(1 - Math.max(0, levels.length - 6) * 0.12);
  const headings = texts.filter((b) => b.node.type === "heading");
  const top = Math.max(...headings.map((b) => b.text!.size), 0);
  const louder = headings.length
    ? texts.filter((b) => b.node.type === "text" && b.text!.size > top * 1.3)
    : [];
  return finding(
    contrast * tidy * (1 - louder.length / texts.length),
    `${levels.length} type sizes, the largest ${ratio.toFixed(1)}× the middle one`,
    louder,
  );
}

/** The colour behind a box: its own fill, else the last thing painted under its middle. */
export function backgroundOf(doc: RuneDocument, m: Measured, index: number): string {
  const box = m.boxes[index]!;
  const cx = box.x + Math.min(box.width, 40) / 2;
  const cy = box.y + box.height / 2;
  for (let i = index; i >= 0; i--) {
    const b = m.boxes[i]!;
    if (i !== index && (cx < b.x || cx > b.x + b.width || cy < b.y || cy > b.y + b.height))
      continue;
    const fill = colorOf(doc, b.style.backgroundColor);
    if (fill && (b.style.opacity ?? 1) > 0.5) return fill;
  }
  const page = Object.values(doc.dna.color).find((c) => c.role === "bg");
  return page?.value.slice(0, 7) ?? "#FFFFFF";
}

export interface ContrastFailure {
  box: Box;
  ratio: number;
  needed: number;
  background: string;
}

export function contrastFailures(doc: RuneDocument, m: Measured) {
  const failures: ContrastFailure[] = [];
  let checked = 0;
  m.boxes.forEach((box, i) => {
    if (!box.text?.content.trim()) return;
    checked++;
    const ink = inkColor(doc, m, box);
    const background = backgroundOf(doc, m, i);
    const large = box.text.size >= 24 || (box.text.size >= 18.66 && box.text.weight >= 700);
    const needed = large ? 3 : 4.5;
    const ratio = contrastRatio(ink, background);
    if (ratio < needed) failures.push({ box, ratio, needed, background });
  });
  return { failures, checked };
}

function contrast(doc: RuneDocument, m: Measured): Finding {
  const { failures, checked } = contrastFailures(doc, m);
  if (!checked) return finding(1, "No text");
  const passed = 1 - failures.length / checked;
  return finding(
    // One unreadable line already matters.
    failures.length ? passed * 0.7 : 1,
    failures.length
      ? `${failures.length} of ${checked} texts are too faint to read`
      : "All text meets AA contrast",
    failures.map((f) => f.box),
  );
}

function harmony(doc: RuneDocument, m: Measured): Finding {
  const used = new Map<string, Box[]>();
  const add = (value: unknown, box: Box) => {
    const hex = colorOf(doc, value);
    if (hex) used.set(hex, [...(used.get(hex) ?? []), box]);
  };
  for (const box of m.boxes) {
    if (box.text) add(inkColor(doc, m, box), box);
    add(box.style.backgroundColor, box);
    if (box.style.borderWidth) add(box.style.borderColor, box);
    const assetId = (box.node.props as { assetId?: string | null }).assetId;
    const asset = assetId ? doc.assets[assetId] : undefined;
    if (asset?.kind === "vector") {
      for (const node of Object.values(asset.nodes)) {
        add(node.fill, box);
        add(node.stroke, box);
      }
    }
  }
  const hues = [...used]
    .map(([hex, boxes]) => ({ ...hexToOklch(hex), boxes }))
    .filter((c) => c.c > 0.05)
    .sort((a, b) => a.h - b.h);
  if (!hues.length) return finding(1, "Neutral colours only");
  const families: (typeof hues)[] = [];
  for (const c of hues) {
    const family = families.at(-1);
    if (family && c.h - family.at(-1)!.h <= 32) family.push(c);
    else families.push([c]);
  }
  // Red sits at both ends of the circle.
  if (families.length > 1 && hues[0]!.h + 360 - hues.at(-1)!.h <= 32) {
    families[0]!.push(...families.pop()!);
  }
  const n = families.length;
  const score = [1, 1, 1, 0.85, 0.6, 0.42, 0.3][n] ?? 0.2;
  const spare = [...families].sort((a, b) => b.length - a.length).slice(3);
  return finding(
    score,
    `${n} hue ${n === 1 ? "family" : "families"}`,
    spare.flatMap((f) => f.flatMap((c) => c.boxes)),
  );
}

function balance(m: Measured, fixed: boolean): Finding {
  const items = m.boxes.filter((b) => isContent(b) && b.width < m.width * 0.9);
  if (!fixed || items.length < 2) return finding(1, "Nothing to weigh");
  let weight = 0;
  let x = 0;
  let y = 0;
  for (const b of items) {
    const w = Math.sqrt(Math.max(1, b.width * b.height));
    weight += w;
    x += (b.x + b.width / 2) * w;
    y += (b.y + b.height / 2) * w;
  }
  const dx = x / weight / m.width - 0.5;
  const dy = y / weight / m.height - 0.5;
  const off = (d: number) => clamp((Math.abs(d) - 0.14) / 0.3);
  return finding(
    1 - off(dx) - off(dy) * 0.5,
    Math.abs(dx) < 0.14 && Math.abs(dy) < 0.14
      ? "Weight sits near the middle"
      : `Weight leans ${Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "up" : "down"}`,
  );
}

/** Text or controls that leave the canvas or do not fit their own box. */
export function spilling(m: Measured, fixed: boolean): Box[] {
  const slack = Math.max(3, m.width * 0.006);
  return m.boxes.filter((b) => {
    if (!b.text?.content.trim() && b.node.type !== "button") return false;
    if (b.text?.spills) return true;
    if (b.text && b.text.needed > b.height + b.text.size * 0.5) return true;
    if (b.x < -slack || b.x + b.width > m.width + slack) return true;
    return fixed && (b.y < -slack || b.y + b.height > m.height + slack);
  });
}

const within = (a: Box, b: Box) =>
  a.x >= b.x - 1 &&
  a.y >= b.y - 1 &&
  a.x + a.width <= b.x + b.width + 1 &&
  a.y + a.height <= b.y + b.height + 1;

/**
 * Words, buttons, icons and pictures that run into each other. Drawings are judged by the
 * legibility measure, and something wholly inside a picture was put there on purpose.
 */
export function colliding(m: Measured): Box[] {
  const solid = m.boxes.filter((b) =>
    b.text
      ? Boolean(b.text.content.trim()) || b.node.type === "button"
      : b.node.type === "icon" || b.node.type === "image",
  );
  const out: Box[] = [];
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i]!;
      const b = solid[j]!;
      if (a.node.type === "image" && within(b, a)) continue;
      if (b.node.type === "image" && within(a, b)) continue;
      const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      // Line boxes overlap a little where line heights are tight; a third of a line is a collision.
      const line = Math.min(a.text?.size ?? 16, b.text?.size ?? 16);
      if (w > line && h > line * 0.45) out.push(b);
    }
  }
  return [...new Set(out)];
}

/** Everything that does not fit, for those who only need to know whether a layout works. */
export function overflowing(m: Measured, fixed: boolean): Box[] {
  return [...new Set([...spilling(m, fixed), ...colliding(m)])];
}

/** How much of a fixed canvas the content reaches across. */
function canvas(m: Measured, fixed: boolean): Finding {
  const items = m.boxes.filter((b) => isContent(b) && b.width < m.width * 0.98);
  if (!fixed || !items.length) return finding(1, "Nothing to measure");
  const left = Math.max(0, Math.min(...items.map((b) => b.x)));
  const top = Math.max(0, Math.min(...items.map((b) => b.y)));
  const right = Math.min(m.width, Math.max(...items.map((b) => b.x + b.width)));
  const bottom = Math.min(m.height, Math.max(...items.map((b) => b.y + b.height)));
  const share = (Math.max(0, right - left) * Math.max(0, bottom - top)) / (m.width * m.height);
  return finding(
    (share - 0.1) / 0.4,
    `Content reaches across ${Math.round(share * 100)}% of the canvas`,
    share < 0.5 ? items : [],
  );
}

export const VIEWS = [
  { name: "desktop", width: 1280 },
  { name: "tablet", width: 768, breakpoint: "tablet" },
  { name: "phone", width: 390, breakpoint: "mobile" },
] as const;

/** Whether a page still fits at each of the three widths it is published for. */
function responsive(doc: RuneDocument, pageId: string, fixed: boolean): Finding {
  if (fixed) return finding(1, "Fixed size");
  let worst = 1;
  const failing: Box[] = [];
  const names: string[] = [];
  for (const view of VIEWS) {
    const m = measure(doc, pageId, view);
    const texts = m.boxes.filter((b) => b.text?.content.trim() || b.node.type === "button").length;
    const out = overflowing(m, false);
    if (!out.length) continue;
    failing.push(...out);
    names.push(view.name);
    worst = Math.min(worst, 0.8 - (out.length / Math.max(1, texts)) * 1.6);
  }
  return finding(
    worst,
    names.length ? `Does not fit on ${names.join(" and ")}` : "Fits desktop, tablet and phone",
    failing,
  );
}

function legibility(doc: RuneDocument, m: Measured): Finding {
  const found = crossings(doc, m);
  const texts = m.boxes.filter((b) => b.text?.content.trim()).length || 1;
  const weight = found.reduce((sum, c) => sum + c.severity, 0);
  return finding(
    found.length ? 0.55 - weight / texts : 1,
    found.length
      ? `${found.length} of ${texts} texts run across a drawing or picture`
      : "No words run across artwork",
    found.map((c) => c.box),
  );
}

export interface ScoreOptions {
  /** Boxes measured by the canvas, keyed by node id; they replace the estimate. */
  boxes?: Readonly<Record<string, { x: number; y: number; width: number; height: number }>>;
}

export function scorePage(doc: RuneDocument, pageId: string, options: ScoreOptions = {}): Score {
  const m = measure(doc, pageId);
  if (options.boxes) {
    for (const box of m.boxes) Object.assign(box, options.boxes[box.id]);
  }
  const fixed = Boolean(doc.pages[pageId]?.artboard);
  const out = spilling(m, fixed);
  const hits = colliding(m);
  const texts = m.boxes.filter((b) => b.text?.content.trim()).length || 1;
  const metrics: Record<Metric, Finding> = {
    alignment: alignment(m),
    spacing: spacing(m),
    hierarchy: hierarchy(m),
    contrast: contrast(doc, m),
    harmony: harmony(doc, m),
    balance: balance(m, fixed),
    overflow: finding(
      out.length ? 0.8 - (out.length / texts) * 1.6 : 1,
      out.length ? `${out.length} texts spill their box or leave the canvas` : "Everything fits",
      out,
    ),
    legibility: legibility(doc, m),
    collisions: finding(
      hits.length ? 0.8 - (hits.length / texts) * 1.6 : 1,
      hits.length ? `${hits.length} elements run into another` : "Nothing overlaps",
      hits,
    ),
    canvas: canvas(m, fixed),
    responsive: responsive(doc, pageId, fixed),
  };
  const average = METRICS.reduce((sum, key) => sum + metrics[key].score * WEIGHTS[key], 0);
  // One bad measure is not averaged away: the worst sets a ceiling on the whole.
  const overall = Math.min(
    average,
    ...METRICS.map((key) => metrics[key].score + (HARD.includes(key) ? 0.12 : 0.45)),
  );
  return { overall: Math.round(overall * 1000) / 1000, metrics };
}
