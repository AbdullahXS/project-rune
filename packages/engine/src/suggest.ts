/**
 * Improvements worth offering: each is a small set of ordinary operations that was tried on a copy
 * and measurably raised the score. Nothing here changes a design; applying is the person's choice.
 */
import {
  commit,
  createId,
  type Operation,
  type RuneDocument,
  type StyleProps,
} from "@rune/document";
import { hexToOklch } from "@rune/presets";
import { crossings } from "./legibility.ts";
import { type Box, colorOf, type Measured, measure, textMetrics } from "./measure.ts";
import {
  colliding,
  contrastFailures,
  type Metric,
  type Score,
  scorePage,
  spilling,
  VIEWS,
} from "./score.ts";
import { readableText } from "./styles.ts";

export interface Suggestion {
  id: string;
  metric: Metric;
  /** What would change, in words for the person. */
  reason: string;
  nodeIds: string[];
  /** One undo step when applied together. */
  operations: Operation[];
  /** How much the measure it addresses rises, and the total. */
  gain: { metric: number; overall: number };
}

interface Idea {
  metric: Metric;
  reason: string;
  operations: Operation[];
}

const nodeId = (box: Box) => box.id.split("/").at(-1)!;
const quote = (box: Box) => {
  const text = box.text?.content.trim() ?? box.node.name ?? box.node.type;
  return `“${text.length > 28 ? `${text.slice(0, 27)}…` : text}”`;
};

const style = (
  id: string,
  set: StyleProps,
  target: "base" | "tablet" | "mobile" = "base",
): Operation => ({ type: "node.updateStyle", params: { nodeId: id, target, set } });

const apply = (doc: RuneDocument, ops: Operation[]) => {
  const result = commit(doc, ops, { actor: "user", ids: createId, maxOps: 2_000 });
  return result.ok ? result.doc : null;
};

/** Smaller type for one node until `fine` says it no longer has its problem. */
function shrink(
  doc: RuneDocument,
  pageId: string,
  box: Box,
  troubled: (m: Measured) => Box[],
): Operation[] {
  let size = textMetrics(doc, box.node, box.style).size;
  const floor = size * 0.5;
  let current = doc;
  while (size > floor) {
    size = Math.max(6, Math.round(size * 0.92 * 10) / 10);
    const op = style(nodeId(box), { fontSize: size });
    const next = apply(current, [op]);
    if (!next) break;
    current = next;
    if (!troubled(measure(current, pageId)).some((b) => b.id === box.id)) return [op];
    if (size <= 6) break;
  }
  return [];
}

function* ideas(doc: RuneDocument, pageId: string, score: Score): Generator<Idea | null> {
  const m = measure(doc, pageId);
  const page = doc.pages[pageId]!;
  const fixed = Boolean(page.artboard);
  const low = (metric: Metric) => score.metrics[metric].score < 0.98;

  if (low("contrast")) {
    const fixes = readableText(doc, [pageId]);
    for (const box of contrastFailures(doc, m).failures.map((f) => f.box)) {
      const op = fixes.find(
        (o) =>
          o.type === "node.updateStyle" && (o.params as { nodeId: string }).nodeId === nodeId(box),
      );
      if (op)
        yield { metric: "contrast", reason: `Darken or lighten ${quote(box)}`, operations: [op] };
    }
  }

  if (low("overflow")) {
    for (const box of spilling(m, fixed)) {
      const past = box.x + box.width - m.width;
      if (box.style.position === "absolute" && (past > 0 || box.x < 0)) {
        const left = Math.round(Math.max(0, Math.min(box.x, m.width - box.width)));
        yield {
          metric: "overflow",
          reason: `Move ${quote(box)} inside the canvas`,
          operations: [style(nodeId(box), { left })],
        };
      }
      if (box.text) {
        const operations = shrink(doc, pageId, box, (next) => spilling(next, fixed));
        if (operations.length)
          yield { metric: "overflow", reason: `Fit ${quote(box)} in its box`, operations };
        else yield null;
      }
    }
  }

  if (low("legibility")) {
    for (const { box } of crossings(doc, m)) {
      const operations = shrink(doc, pageId, box, (next) => crossings(doc, next).map((c) => c.box));
      if (operations.length)
        yield {
          metric: "legibility",
          reason: `Pull ${quote(box)} clear of the artwork`,
          operations,
        };
      else yield null;
    }
  }

  if (low("collisions")) {
    const hits = colliding(m);
    for (const box of hits) {
      if (box.style.position !== "absolute") {
        if (box.text) {
          const operations = shrink(doc, pageId, box, colliding);
          if (operations.length)
            yield { metric: "collisions", reason: `Make room around ${quote(box)}`, operations };
        }
        continue;
      }
      const other = m.boxes.find(
        (o) =>
          o !== box &&
          (o.text || o.node.type === "image" || o.node.type === "icon") &&
          o.x < box.x + box.width &&
          box.x < o.x + o.width &&
          o.y < box.y + box.height &&
          box.y < o.y + o.height,
      );
      if (!other) continue;
      const parentTop = box.parent >= 0 ? m.boxes[box.parent]!.y : 0;
      yield {
        metric: "collisions",
        reason: `Move ${quote(box)} below ${quote(other)}`,
        operations: [
          style(nodeId(box), {
            top: Math.round(other.y + other.height - parentTop + m.height * 0.015),
          }),
        ],
      };
    }
  }

  if (low("hierarchy")) {
    const texts = m.boxes.filter((b) => b.text?.content.trim() && b.node.type !== "button");
    const headings = texts.filter((b) => b.node.type === "heading");
    const top = (headings.length ? headings : texts).sort((a, b) => b.text!.size - a.text!.size)[0];
    if (top) {
      for (const factor of [1.5, 1.25]) {
        yield {
          metric: "hierarchy",
          reason: `Enlarge ${quote(top)} so it leads`,
          operations: [
            style(nodeId(top), { fontSize: Math.min(400, Math.round(top.text!.size * factor)) }),
          ],
        };
      }
      for (const loud of texts.filter(
        (b) => b.node.type === "text" && b.text!.size > top.text!.size,
      )) {
        yield {
          metric: "hierarchy",
          reason: `Quieten ${quote(loud)}`,
          operations: [style(nodeId(loud), { fontSize: Math.round(top.text!.size * 0.5) })],
        };
      }
    }
  }

  if (low("alignment")) {
    const edges = m.boxes.filter((b) => b.text || b.node.type === "image").map((b) => b.x);
    for (const id of score.metrics.alignment.nodes) {
      const box = m.boxes.find((b) => b.id.split("/")[0] === id);
      if (!box) continue;
      if (box.style.position === "absolute") {
        const near = edges
          .filter((x) => Math.abs(x - box.x) > 1 && Math.abs(x - box.x) < m.width * 0.12)
          .sort((a, b) => Math.abs(a - box.x) - Math.abs(b - box.x))[0];
        if (near === undefined) continue;
        const parentLeft = box.parent >= 0 ? m.boxes[box.parent]!.x : 0;
        yield {
          metric: "alignment",
          reason: `Line ${quote(box)} up with its neighbours`,
          operations: [style(nodeId(box), { left: Math.round(near - parentLeft) })],
        };
      } else if (box.style.marginLeft || box.style.marginTop) {
        yield {
          metric: "alignment",
          reason: `Remove the odd offset on ${quote(box)}`,
          operations: [style(nodeId(box), { marginLeft: 0, marginTop: 0 })],
        };
      }
    }
  }

  if (low("spacing")) {
    const odd = m.boxes.filter(
      (b) =>
        score.metrics.spacing.nodes.includes(b.id) && (b.style.marginTop || b.style.marginLeft),
    );
    if (odd.length) {
      yield {
        metric: "spacing",
        reason: `Even out the spacing of ${odd.length} elements`,
        operations: odd.map((b) => style(nodeId(b), { marginTop: 0, marginLeft: 0 })),
      };
    }
  }

  if (low("harmony")) {
    const tokens = Object.entries(doc.dna.color).map(([key, c]) => ({
      key,
      at: hexToOklch(c.value.slice(0, 7)),
    }));
    const operations: Operation[] = [];
    for (const box of m.boxes) {
      const set: Record<string, unknown> = {};
      for (const prop of ["color", "backgroundColor", "borderColor"] as const) {
        const value = box.style[prop];
        if (typeof value !== "string" || !colorOf(doc, value)) continue;
        const at = hexToOklch(colorOf(doc, value)!);
        const best = tokens.reduce((a, b) => {
          const d = (t: typeof a) =>
            Math.abs(t.at.l - at.l) +
            Math.min(Math.abs(t.at.h - at.h), 360 - Math.abs(t.at.h - at.h)) / 360;
          return d(b) < d(a) ? b : a;
        });
        set[prop] = { token: `color.${best.key}` };
      }
      if (Object.keys(set).length) operations.push(style(nodeId(box), set as StyleProps));
    }
    if (operations.length) {
      yield {
        metric: "harmony",
        reason: `Use the project's colours on ${operations.length} elements`,
        operations,
      };
    }
  }

  const movable = m.boxes.filter(
    (b) => b.style.position === "absolute" && b.width < m.width * 0.95,
  );
  if (fixed && movable.length && (low("balance") || low("canvas"))) {
    const top = movable.filter((b) => !movable.includes(m.boxes[b.parent]!));
    const left = Math.min(...top.map((b) => b.x));
    const right = Math.max(...top.map((b) => b.x + b.width));
    const up = Math.min(...top.map((b) => b.y));
    const down = Math.max(...top.map((b) => b.y + b.height));
    if (low("balance")) {
      const dx = (m.width - right - left) / 2;
      const dy = (m.height - down - up) / 2;
      yield {
        metric: "balance",
        reason: "Centre the content on the canvas",
        operations: top.map((b) =>
          style(nodeId(b), {
            left: Math.round((b.style.left as number) + dx),
            top: Math.round(((b.style.top as number) ?? b.y) + dy),
          }),
        ),
      };
    }
    if (low("canvas")) {
      const f = Math.min(2, (m.width * 0.86) / (right - left), (m.height * 0.86) / (down - up));
      if (f > 1.1) {
        const x = (m.width - (right - left) * f) / 2;
        const y = (m.height - (down - up) * f) / 2;
        yield {
          metric: "canvas",
          reason: "Use more of the canvas",
          operations: m.boxes.flatMap((b) => {
            const set: StyleProps = {};
            if (top.includes(b)) {
              set.left = Math.round(x + (b.x - left) * f);
              set.top = Math.round(y + (b.y - up) * f);
            }
            if (typeof b.style.width === "number") set.width = Math.round(b.style.width * f);
            if (typeof b.style.height === "number") set.height = Math.round(b.style.height * f);
            if (b.style.fontSize) set.fontSize = Math.min(400, Math.round(b.style.fontSize * f));
            return Object.keys(set).length ? [style(nodeId(b), set)] : [];
          }),
        };
      }
    }
  }

  if (!fixed && low("responsive")) {
    for (const view of VIEWS.slice(1) as unknown as {
      name: string;
      width: number;
      breakpoint: "tablet" | "mobile";
    }[]) {
      const narrow = measure(doc, pageId, view);
      const operations: Operation[] = [];
      const seen = new Set<string>();
      for (const box of [...spilling(narrow, false), ...colliding(narrow)]) {
        // The fix belongs to whatever refuses to narrow: the box itself or one that holds it.
        for (let b: Box | undefined = box; b; b = narrow.boxes[b.parent]) {
          const s = b.style;
          const set: Record<string, unknown> = {};
          if (typeof s.width === "number" && s.width > view.width) set.width = "100%";
          if (s.display === "flex" && s.flexDirection !== "column" && s.flexWrap !== "wrap")
            set.flexWrap = "wrap";
          if (s.gridColumns && s.gridColumns > 1) set.gridColumns = 1;
          if (b === box && b.text && b.text.size > 32 && b.text.spills)
            set.fontSize = Math.round(b.text.size * 0.6);
          if (b === box && s.whiteSpace === "nowrap") set.whiteSpace = "normal";
          const id = nodeId(b);
          if (Object.keys(set).length && !seen.has(id)) {
            seen.add(id);
            operations.push(style(id, set as StyleProps, view.breakpoint));
          }
        }
      }
      if (operations.length)
        yield { metric: "responsive", reason: `Make it fit on ${view.name}`, operations };
    }
  }
}

/**
 * Tries one idea per step, so a caller can yield to the screen or stop between them. Each result
 * was measured on a copy of the design as it is now, so they can be applied in any order.
 */
export function* suggestSteps(
  doc: RuneDocument,
  pageId: string,
  limit = 12,
): Generator<number, { score: Score; suggestions: Suggestion[] }> {
  const score = scorePage(doc, pageId);
  const suggestions: Suggestion[] = [];
  const done = new Set<string>();
  let tried = 0;
  for (const idea of ideas(doc, pageId, score)) {
    if (suggestions.length >= limit || tried >= 60) break;
    yield ++tried;
    if (!idea) continue;
    const nodeIds = [
      ...new Set(
        idea.operations.flatMap((o) =>
          o.type === "node.updateStyle" ? [(o.params as { nodeId: string }).nodeId] : [],
        ),
      ),
    ];
    const id = `${idea.metric}:${nodeIds.join(",")}`;
    if (done.has(id)) continue;
    // Locked layers are left out of anything offered.
    if (nodeIds.some((n) => doc.nodes[n]?.locked)) continue;
    const next = apply(doc, idea.operations);
    if (!next) continue;
    const after = scorePage(next, pageId);
    const gain = {
      metric: after.metrics[idea.metric].score - score.metrics[idea.metric].score,
      overall: after.overall - score.overall,
    };
    const harms = (["contrast", "overflow", "legibility", "collisions"] as const).some(
      (key) => after.metrics[key].score < score.metrics[key].score - 0.001,
    );
    if (gain.metric < 0.005 || gain.overall < -0.002 || harms) continue;
    done.add(id);
    suggestions.push({
      id,
      metric: idea.metric,
      reason: idea.reason,
      nodeIds,
      operations: idea.operations,
      gain,
    });
  }
  suggestions.sort((a, b) => b.gain.overall - a.gain.overall || b.gain.metric - a.gain.metric);
  return { score, suggestions };
}

export function suggest(doc: RuneDocument, pageId: string, limit?: number) {
  const steps = suggestSteps(doc, pageId, limit);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}
