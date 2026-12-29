/** Turns the parts of an imported page into the operations that make the same page in a project. */
import {
  type Asset,
  createId,
  HexColorSchema,
  type IdFactory,
  type ImageAsset,
  type NodeSpec,
  type Operation,
  SafeHrefSchema,
  type StyleProps,
} from "@rune/document";
import {
  around,
  type Box,
  type ImportedPage,
  type Look,
  type Part,
  plural,
  room,
  type TextPart,
} from "./parts.ts";

/** The font that stands in for the one in the file, and what is known about it. */
export interface FontChoice {
  /** `font.…` of the project. */
  token: `font.${string}`;
  /** Of one em. */
  ascent: number;
  descent: number;
  /** Heaviest and lightest cut there is. */
  weights: readonly number[];
  /** Pixels a piece of text takes, without letter spacing. */
  width(text: string, look: { size: number; weight: number; italic: boolean }): number;
}
export interface BuildContext {
  ids?: IdFactory;
  /** The stored pictures, by the keys of the file. */
  pictures: ReadonlyMap<string, ImageAsset>;
  font(part: TextPart): FontChoice;
}
export interface Built {
  nodes: NodeSpec[];
  /** Drawings the nodes show. Pictures are added by whoever stored them. */
  assets: Asset[];
  locked: string[];
  /** Elements that could not be made. */
  missing: number;
}

const round = (n: number) => Math.round(n * 100) / 100;
const within = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const colour = (c: string, otherwise = "#000000") =>
  c === "transparent" || HexColorSchema.safeParse(c).success ? c : otherwise;
const nearestWeight = (weights: readonly number[], wanted: number) =>
  weights.reduce(
    (a, b) => (Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a),
    weights[0] ?? 400,
  );
/** Letters are moved apart or together by this much of an em at most, to fill the width they had. */
const MOST_SPACING = 0.07;

function lookStyle(part: Look): StyleProps {
  const { shadow, blur, opacity, blend, rotate, flipX, flipY, clip } = part;
  const transform = {
    ...(rotate && { rotate: round(within(rotate, -360, 360)) }),
    ...(flipX && { flipX: true }),
    ...(flipY && { flipY: true }),
  };
  const filter = {
    ...(blur && { blur: round(within(blur, 0, 200)) }),
    ...(shadow && {
      dropShadow: {
        x: round(within(shadow.x, -200, 200)),
        y: round(within(shadow.y, -200, 200)),
        // The filter counts in deviations, of which a shadow is two wide.
        blur: round(within(shadow.blur / 2, 0, 400)),
        color: colour(shadow.color),
      },
    }),
  };
  return {
    ...(opacity !== undefined &&
      opacity < 0.999 && { opacity: Math.round(within(opacity, 0, 1) * 1000) / 1000 }),
    ...(blend &&
      blend !== "normal" && { mixBlendMode: blend as NonNullable<StyleProps["mixBlendMode"]> }),
    ...(Object.keys(transform).length > 0 && { transform }),
    ...(Object.keys(filter).length > 0 && { filter }),
    ...(clip &&
      clip.length >= 3 &&
      clip.length <= 64 && {
        clipShape: {
          type: "polygon" as const,
          points: clip.map(([x, y]): [number, number] => [
            round(within(x, -100, 200)),
            round(within(y, -100, 200)),
          ]),
        },
      }),
  };
}

/** Measures a part of the text as its runs have it. */
function lineWidth(part: TextPart, font: FontChoice, from: number, to: number): number {
  let sum = 0;
  let at = from;
  const add = (end: number, run?: TextPart["runs"][number]) => {
    if (end <= at) return;
    const k = (run?.scale ?? 1) * (run?.script ? 0.75 : 1);
    let piece = part.text.slice(at, end);
    if (part.caps) piece = piece.toUpperCase();
    sum += font.width(piece, {
      size: part.size * k,
      weight: nearestWeight(font.weights, run?.weight ?? part.weight),
      italic: run?.italic ?? part.italic,
    });
    at = end;
  };
  for (const run of part.runs) {
    if (run.end <= from || run.start >= to) continue;
    add(Math.max(from, run.start));
    add(Math.min(to, run.end), run);
  }
  add(to);
  return sum;
}

/** The lines a text has in the file, also those of a paragraph that flows by itself now. */
function linesIn({ text, breaks = [] }: TextPart): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  let from = 0;
  const soft = new Set(breaks);
  for (let i = 0; i <= text.length; i++) {
    if (soft.has(i)) {
      out.push({ from, to: text[i - 1] === " " ? i - 1 : i });
      from = i;
    }
    if (i === text.length || text[i] === "\n") {
      out.push({ from, to: i });
      from = i + 1;
    }
  }
  return out;
}

function textNode(
  part: TextPart,
  context: BuildContext,
  origin: Box,
): { spec: NodeSpec; box: Box } {
  const font = context.font(part);
  const size = round(within(part.size, 6, 400));
  const lineHeight = Math.round(within(part.lineHeight, 0.5, 4) * 1000) / 1000;
  const lines = linesIn(part);
  let spacing = within(part.spacing, -0.2, 1);
  const natural = lines.map(({ from, to }) => lineWidth(part, font, from, to));
  if (part.widths) {
    let [has, wants, letters] = [0, 0, 0];
    lines.forEach((line, i) => {
      const wanted = part.widths?.[i];
      const count = line.to - line.from;
      if (!wanted || count < 2) return;
      has += natural[i] ?? 0;
      wants += wanted;
      letters += count;
    });
    if (letters > 0) {
      const even = (wants - has) / letters / size;
      spacing = within(
        even,
        Math.max(-0.2, spacing - MOST_SPACING),
        Math.min(1, spacing + MOST_SPACING),
      );
    }
  }
  spacing = Math.round(spacing * 10000) / 10000;
  const drawn = lines.map(({ from, to }, i) => (natural[i] ?? 0) + (to - from) * spacing * size);
  const longest = Math.max(1, ...drawn);
  // What flows gets room for its longest line, or a word of it would move down.
  const width = part.flows
    ? Math.max(part.box.width, part.breaks ? Math.min(longest + 1, 1.1 * part.box.width) : 0)
    : longest;
  const height = lines.length * lineHeight * size;
  // The first base line stays where it was, whatever room the new font has above it.
  const top = part.baseline - ((lineHeight - font.ascent - font.descent) / 2 + font.ascent) * size;
  const shift =
    part.align === "center"
      ? (part.box.width - width) / 2
      : part.align === "right"
        ? part.box.width - width
        : 0;
  let box: Box = {
    x: part.box.x + shift,
    y: top,
    width,
    height: part.flows ? Math.max(height, part.box.height) : height,
  };
  const angle = ((part.rotate ?? 0) * Math.PI) / 180;
  if (angle) {
    // Turned around the middle of the old box; the new middle moves along with the turn.
    const [cx, cy] = [part.box.x + part.box.width / 2, part.box.y + part.box.height / 2];
    const [dx, dy] = [box.x + box.width / 2 - cx, box.y + box.height / 2 - cy];
    box = {
      ...box,
      x: cx + dx * Math.cos(angle) - dy * Math.sin(angle) - box.width / 2,
      y: cy + dx * Math.sin(angle) + dy * Math.cos(angle) - box.height / 2,
    };
  }
  const weight = nearestWeight(font.weights, part.weight);
  // One line on the left is as wide as its words, like one that was typed here.
  const free = !part.flows && !angle && part.align === "left";
  const runs = part.runs.slice(0, 5000).map((run) => {
    const { weight: heavy, scale, color, href, ...rest } = run;
    return {
      ...rest,
      ...(heavy !== undefined && { weight: nearestWeight(font.weights, heavy) }),
      ...(scale !== undefined && { scale: round(within(scale, 0.05, 20)) }),
      ...(color !== undefined && { color: colour(color) }),
      ...(href && SafeHrefSchema.safeParse(href).success && { href }),
    };
  });
  const base: StyleProps = {
    ...place(box, origin),
    fontFamily: { token: font.token },
    fontSize: size,
    fontWeight: weight,
    lineHeight,
    ...(spacing && { letterSpacing: spacing }),
    ...(part.italic && { fontStyle: "italic" }),
    ...(part.align !== "left" && { textAlign: part.align }),
    ...(part.caps && { textTransform: part.caps }),
    color: colour(part.color),
    ...(part.stroke && {
      textStroke: {
        width: round(within(part.stroke.width, 0, 40)),
        color: colour(part.stroke.color),
      },
    }),
    ...(!part.flows && { whiteSpace: "nowrap" }),
    ...lookStyle(part),
  };
  delete base.height;
  if (free) delete base.width;
  const words = part.text.replace(/\s+/g, " ").trim();
  return {
    box,
    spec: {
      type: "text",
      name: (part.name || words).slice(0, 60),
      props: { text: part.text, ...(runs.length > 0 && { runs }) },
      style: { base },
    },
  };
}

const place = (box: Box, origin: Box): StyleProps => ({
  position: "absolute",
  left: round(within(box.x - origin.x, -10_000, 10_000)),
  top: round(within(box.y - origin.y, -10_000, 10_000)),
  width: round(within(box.width, 0.5, 10_000)),
  height: round(within(box.height, 0.5, 10_000)),
});

/** Elements for parts, placed from the corner of `origin`. */
export function nodesOf(parts: readonly Part[], context: BuildContext, origin: Box): Built {
  const { ids = createId } = context;
  const out: Built = { nodes: [], assets: [], locked: [], missing: 0 };
  const make = (part: Part, from: Box): NodeSpec | null => {
    const id = ids("n");
    if (part.locked) out.locked.push(id);
    const common = { id, ...(part.hidden && { hidden: true }) };
    if (part.kind === "text") {
      if (!part.text.trim()) return null;
      return {
        ...textNode({ ...part, text: part.text.slice(0, 100_000) }, context, from).spec,
        ...common,
      };
    }
    const name = (
      part.name ||
      (part.kind === "group" ? "Group" : part.kind === "picture" ? "Picture" : "Drawing")
    ).slice(0, 120);
    const style = { base: { ...place(part.box, from), ...lookStyle(part) } };
    if (part.kind === "vector") {
      out.assets.push(part.asset);
      return { ...common, type: "vector", name, props: { assetId: part.asset.id }, style };
    }
    if (part.kind === "picture") {
      const asset = context.pictures.get(part.picture);
      if (!asset) {
        out.missing++;
        return null;
      }
      const c = part.crop;
      const crop = c && {
        x: within(c.x, 0, 0.999),
        y: within(c.y, 0, 0.999),
        width: within(c.width, 0.001, 1 - within(c.x, 0, 0.999)),
        height: within(c.height, 0.001, 1 - within(c.y, 0, 0.999)),
      };
      return {
        ...common,
        type: "image",
        name,
        props: { assetId: asset.id, ...(crop && { crop }) },
        style: { base: { ...style.base, objectFit: "fill" } },
      };
    }
    const children = part.children.flatMap((c) => make(c, part.box) ?? []);
    if (children.length === 0) return null;
    return {
      ...common,
      type: "frame",
      name,
      style: { base: { ...style.base, ...(part.cut && { overflow: "hidden" as const }) } },
      children,
    };
  };
  out.nodes = parts.flatMap((p) => make(p, origin) ?? []);
  return out;
}

const count = (spec: NodeSpec): number =>
  1 + (spec.children ?? []).reduce((n, c) => n + count(c), 0);

/** Steps that put a node somewhere, in as many pieces as the limits of one step ask for. */
export function insertOps(spec: NodeSpec, parentId: string): Operation[] {
  const children = spec.children ?? [];
  if (children.length <= 400 && count(spec) <= 1000) {
    return [{ type: "node.insert", params: { parentId, node: spec } }];
  }
  const { children: _, ...empty } = spec;
  const id = spec.id as string;
  return [
    { type: "node.insert", params: { parentId, node: empty } },
    ...children.flatMap((c) => insertOps(c, id)),
  ];
}

/** More than a container holds is put into frames of its own. */
const MOST_CHILDREN = 1500;
function inFrames(nodes: NodeSpec[], width: number, height: number, ids: IdFactory): NodeSpec[] {
  if (nodes.length <= MOST_CHILDREN) return nodes;
  const out: NodeSpec[] = [];
  for (let i = 0; i < nodes.length; i += MOST_CHILDREN) {
    out.push({
      id: ids("n"),
      type: "frame",
      name: `Elements ${i + 1} to ${Math.min(nodes.length, i + MOST_CHILDREN)}`,
      style: { base: { position: "absolute", left: 0, top: 0, width, height } },
      children: nodes.slice(i, i + MOST_CHILDREN),
    });
  }
  return out;
}

export interface PageBuild {
  ops: Operation[];
  pageId: string;
  missing: number;
}

/** A page of its own, with the size of the page in the file. */
export function pageOps(
  page: ImportedPage,
  context: BuildContext,
  at: { slug: string; position?: { x: number; y: number }; index?: number },
): PageBuild {
  const { ids = createId } = context;
  const { width, height } = page;
  const made = nodesOf(page.parts, context, { x: 0, y: 0, width, height });
  const [pageId, rootId, sectionId] = [ids("p"), ids("n"), ids("n")];
  const section: NodeSpec = {
    id: sectionId,
    type: "section",
    name: "Page",
    style: {
      base: {
        position: "relative",
        width,
        height,
        overflow: "hidden",
        ...(page.background && { backgroundColor: colour(page.background, "#FFFFFF") }),
      },
    },
    children: inFrames(made.nodes, width, height, ids),
  };
  return {
    pageId,
    missing: made.missing,
    ops: [
      {
        type: "page.add",
        params: {
          pageId,
          rootId,
          name: page.name.slice(0, 120) || "Page",
          slug: at.slug,
          artboard: { width, height },
          ...(at.position && { position: at.position }),
          ...(at.index !== undefined && { index: at.index }),
        },
      },
      ...made.assets.map((asset): Operation => ({ type: "asset.add", params: { asset } })),
      ...insertOps(section, rootId),
      ...made.locked.map(
        (nodeId): Operation => ({ type: "node.setLocked", params: { nodeId, locked: true } }),
      ),
    ],
  };
}

/** One element to place on a page that is there: the only part, or a frame with all of them. */
export function elementOf(
  page: ImportedPage,
  context: BuildContext,
): (Omit<Built, "nodes"> & { node: NodeSpec; width: number; height: number }) | null {
  const { ids = createId } = context;
  const [only] = page.parts;
  const area = { x: 0, y: 0, width: page.width, height: page.height };
  if (!only) return null;
  if (page.parts.length === 1 && !page.background) {
    const made = nodesOf(page.parts, context, only.box);
    const [node] = made.nodes;
    if (!node) return null;
    return { ...made, node, width: only.box.width, height: only.box.height };
  }
  const made = nodesOf(page.parts, context, area);
  if (made.nodes.length === 0) return null;
  return {
    ...made,
    ...area,
    node: {
      id: ids("n"),
      type: "frame",
      name: page.name.slice(0, 120),
      style: {
        base: {
          position: "absolute",
          left: 0,
          top: 0,
          width: page.width,
          height: page.height,
          overflow: "hidden",
          ...(page.background && { backgroundColor: colour(page.background, "#FFFFFF") }),
        },
      },
      children: inFrames(made.nodes, page.width, page.height, ids),
    },
  };
}

/** What is lost, in words, when pictures could not be stored. */
export const missingNote = (n: number) => `${plural(n, "picture")} could not be stored`;
export const areaOf = (parts: readonly Part[]) => around(parts.map(room));
