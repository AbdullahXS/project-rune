/** An SVG file as a page with drawings, live text and pictures. */
import type { VectorAsset, VectorNode } from "@rune/document";
import { createId, type IdFactory } from "@rune/document";
import {
  assetBounds,
  type Cut,
  type ImportSvgOptions,
  lies,
  maskPolygon,
  parsePath,
  readSvg,
  type SvgPiece,
  wasDropped,
} from "@rune/graphics";
import { assemble, type Letters } from "./lines.ts";
import {
  around,
  type Box,
  CannotOpen,
  type GroupPart,
  type ImportedFile,
  type Look,
  type Part,
  type PicturePart,
  Report,
  room,
  shifted,
} from "./parts.ts";
import { pictureSize, placed } from "./place.ts";
import type { Measure } from "./widths.ts";

export interface SvgOptions extends Pick<ImportSvgOptions, "maxBytes"> {
  name?: string;
  ids?: IdFactory;
  measure?: Measure;
}
const MAX_SIDE = 10_000;
/** One drawing holds this many shapes on its first level. */
const MAX_ROOTS = 4000;

export function openSvg(source: string, options: SvgOptions = {}): ImportedFile {
  const { ids = createId, measure } = options;
  const read = readSvg(source, { ids, whole: true, maxBytes: options.maxBytes });
  if (!read.ok) throw new CannotOpen(read.reason);
  const report = new Report();
  const pictures: ImportedFile["pictures"] = new Map();
  const name = (options.name || read.title || "Drawing").slice(0, 120);

  const drawing = (roots: readonly string[], called: string, frame?: Box): Part | null => {
    const nodes: Record<string, VectorNode> = {};
    const take = (id: string) => {
      const node = read.nodes[id];
      if (!node) return;
      nodes[id] = node;
      if (node.type === "group") node.children.forEach(take);
    };
    roots.forEach(take);
    const asset: VectorAsset = {
      id: ids("a"),
      kind: "vector",
      name: called.slice(0, 120) || "Drawing",
      viewBox: [0, 0, 1, 1],
      nodes,
      rootIds: [...roots],
      origin: "imported",
    };
    let box = frame;
    if (!box) {
      const found = assetBounds(asset);
      if (!found) return null;
      // Outlines reach over the shape; a drawing cuts off what is outside its frame.
      const reach = Math.max(
        0,
        ...Object.values(nodes).map((n) =>
          n.stroke && n.stroke !== "none"
            ? ((n.strokeWidth ?? 1) / 2) * (n.strokeLinejoin === "round" ? 1 : 1.5)
            : 0,
        ),
      );
      box = {
        x: found.x - reach,
        y: found.y - reach,
        width: Math.max(0.5, found.width + 2 * reach),
        height: Math.max(0.5, found.height + 2 * reach),
      };
    }
    asset.viewBox = [box.x, box.y, box.width, box.height];
    return { kind: "vector", name: asset.name, box, asset };
  };

  /** Cuts of a picture as a part of it, or as an outline over it. */
  const cutPicture = (
    cuts: readonly Cut[],
    at: Omit<Look, "name">,
    part: PicturePart,
    size: { width: number; height: number } | null,
  ): PicturePart | null => {
    let now = part;
    for (const cut of cuts) {
      const how = lies(room(at), cut, 0.5);
      if (how === "outside") return null;
      if (how === "inside") continue;
      const straight = !now.rotate && !now.flipX && !now.flipY;
      if (cut.rect && straight && size && !now.clip) {
        const { box } = now;
        const x = Math.max(box.x, cut.rect.x);
        const y = Math.max(box.y, cut.rect.y);
        const width = Math.min(box.x + box.width, cut.rect.x + cut.rect.width) - x;
        const height = Math.min(box.y + box.height, cut.rect.y + cut.rect.height) - y;
        if (width < 0.01 || height < 0.01) return null;
        const crop = now.crop ?? { x: 0, y: 0, width: 1, height: 1 };
        now = {
          ...now,
          box: { x, y, width, height },
          crop: {
            x: crop.x + ((x - box.x) / box.width) * crop.width,
            y: crop.y + ((y - box.y) / box.height) * crop.height,
            width: (width / box.width) * crop.width,
            height: (height / box.height) * crop.height,
          },
        };
        continue;
      }
      const points = straight ? maskPolygon([parsePath(cut.d)], now.box) : null;
      if (points && !now.clip) {
        now = { ...now, clip: points };
        report.changed("The outline that cuts a picture may have slightly fewer curves", part.name);
      } else report.dropped("A picture is no longer cut out", part.name);
    }
    return now;
  };

  const partsOf = (pieces: readonly SvgPiece[], called: string): Part[] => {
    const out: Part[] = [];
    let shapes: string[] = [];
    let letters: Letters[] = [];
    let cuts: (readonly Cut[])[] = [];
    const flushShapes = () => {
      for (let i = 0; i < shapes.length; i += MAX_ROOTS) {
        const some = shapes.slice(i, i + MAX_ROOTS);
        const only = some.length === 1 ? read.nodes[some[0] as string]?.name : undefined;
        const part = drawing(some, only ?? called);
        if (part) out.push(part);
      }
      shapes = [];
    };
    const flushText = () => {
      for (const part of assemble(letters, measure)) {
        out.push(part);
        const box = room(part);
        for (const list of cuts) {
          if (list.some((cut) => lies(box, cut, 0.2 * part.size) !== "inside")) {
            report.changed(
              "Text is no longer cut at the edge of its frame",
              part.text.slice(0, 30),
            );
            break;
          }
        }
      }
      letters = [];
      cuts = [];
    };
    pieces.forEach((piece, order) => {
      if (piece.kind !== "shape") flushShapes();
      if (piece.kind !== "text") flushText();
      if (piece.kind === "shape") shapes.push(piece.id);
      else if (piece.kind === "text") {
        const first = letters.length;
        letters.push(...lettersOf(piece, order));
        if (piece.cuts.length > 0 && letters.length > first) cuts.push(piece.cuts);
      } else if (piece.kind === "picture") {
        const part = pictureOf(piece);
        if (part) out.push(part);
      } else {
        const children = partsOf(piece.pieces, piece.name);
        const [only] = children;
        const { shadow, blur, blend } = piece.effects;
        const look = {
          ...(piece.opacity < 1 && { opacity: piece.opacity }),
          ...(shadow && { shadow }),
          ...(blur && { blur }),
          ...(blend && { blend }),
        };
        if (children.length === 1 && only) {
          const opacity = (only.opacity ?? 1) * piece.opacity;
          out.push({
            ...only,
            ...look,
            ...(opacity < 1 && { opacity }),
            name: piece.name || only.name,
          });
        } else if (children.length > 1) {
          const group: GroupPart = {
            kind: "group",
            name: piece.name || "Group",
            box: around(children.map(room)),
            ...look,
            children,
          };
          out.push(group);
        }
      }
    });
    flushShapes();
    flushText();
    return out;
  };

  const lettersOf = (piece: Extract<SvgPiece, { kind: "text" }>, order: number): Letters[] => {
    const [a, b, c, d, e, f] = piece.matrix;
    const scale = Math.sqrt(Math.abs(a * d - b * c));
    if (!(scale > 0)) return [];
    let angle = Math.round(((Math.atan2(b, a) * 180) / Math.PI) * 1000) / 1000;
    if (Math.abs(angle) < 0.005) angle = 0;
    if (a * d - b * c < 0) report.changed("Mirrored text was set the right way round");
    else if (
      Math.abs(Math.hypot(a, b) - Math.hypot(c, d)) > 0.03 * Math.hypot(a, b) ||
      Math.abs(a * c + b * d) > 0.03 * scale * scale
    ) {
      report.changed("Stretched or leaning text was set straight");
    }
    let y = 0;
    /** Where the line began, for one that goes on below without saying where. */
    let line = { x: 0, y: 0, size: 0 };
    let began = false;
    return piece.runs.map((run) => {
      y = (run.y ?? y) + run.dy;
      const off = y - line.y;
      const starts =
        !began || run.x !== undefined || run.y !== undefined || Math.abs(off) > 0.7 * line.size;
      const x = run.x ?? line.x;
      if (starts) line = { x, y, size: run.size };
      began = true;
      const raised = !starts && Math.abs(off) > 0.1 * line.size && run.size < 0.9 * line.size;
      const script = run.script ?? (raised ? (off < 0 ? "super" : "sub") : undefined);
      const drop =
        run.line === "middle"
          ? 0.35 * run.size
          : run.line === "top"
            ? 0.75 * run.size
            : run.line === "bottom"
              ? -0.21 * run.size
              : 0;
      const px = x + run.dx;
      const py = y + drop;
      return {
        text: run.text,
        x: a * px + c * py + e,
        y: b * px + d * py + f,
        angle,
        size: run.size * scale,
        family: run.family,
        weight: run.weight,
        italic: run.italic,
        color: run.fill,
        opacity: piece.opacity,
        ...(run.stroke && {
          stroke: { color: run.stroke.color, width: run.stroke.width * scale },
        }),
        spacing: run.size ? run.spacing / run.size : 0,
        anchor: run.anchor,
        follows: !starts,
        underline: run.underline,
        strike: run.strike,
        script,
        href: run.href,
        name: piece.name,
        // Texts next to each other in the file go together, others do not.
        group: piece.name ? order : 0,
      };
    });
  };

  const pictureOf = (piece: Extract<SvgPiece, { kind: "picture" }>): PicturePart | null => {
    const size = pictureSize(piece.bytes);
    let { box } = piece;
    if (size && !(box.width > 0 && box.height > 0)) {
      const ratio = size.width / size.height;
      if (box.width > 0) box = { ...box, height: box.width / ratio };
      else if (box.height > 0) box = { ...box, width: box.height * ratio };
      else box = { ...box, ...size };
    }
    if (!(box.width > 0 && box.height > 0)) return null;
    let crop: Box | undefined;
    if (size && piece.fit !== "none") {
      const fill = piece.fit === "slice" ? Math.max : Math.min;
      const s = fill(box.width / size.width, box.height / size.height);
      const w = size.width * s;
      const h = size.height * s;
      if (piece.fit === "meet") {
        box = {
          x: box.x + (box.width - w) / 2,
          y: box.y + (box.height - h) / 2,
          width: w,
          height: h,
        };
      } else if (w > box.width * 1.001 || h > box.height * 1.001) {
        crop = {
          x: (1 - box.width / w) / 2,
          y: (1 - box.height / h) / 2,
          width: box.width / w,
          height: box.height / h,
        };
      }
    }
    const { leans, ...at } = placed(box, piece.matrix);
    if (leans) report.changed("Leaning pictures were set straight", piece.name);
    const key = `p${pictures.size + 1}`;
    const part: PicturePart = {
      kind: "picture",
      name: piece.name || "Picture",
      ...at,
      ...(piece.opacity < 1 && { opacity: piece.opacity }),
      ...(crop && { crop }),
      picture: key,
    };
    const cut = cutPicture(piece.cuts, at, part, size);
    if (!cut) return null;
    // The same picture placed many times is kept once.
    for (const [known, kept] of pictures) {
      if (kept.kind === "file" && kept.bytes === piece.bytes) return { ...cut, picture: known };
    }
    pictures.set(key, { kind: "file", bytes: piece.bytes });
    return cut;
  };

  const shapesOnly = read.pieces.every((p) => p.kind === "shape");
  const frame: Box | null = read.viewBox && {
    x: read.viewBox[0],
    y: read.viewBox[1],
    width: read.viewBox[2],
    height: read.viewBox[3],
  };
  let parts: Part[];
  if (shapesOnly && read.pieces.length <= MAX_ROOTS) {
    // One drawing with the frame of the file, as it always was.
    const roots = read.pieces.map((p) => (p as { id: string }).id);
    const part = drawing(roots, name, frame ?? undefined);
    parts = part ? [part] : [];
  } else parts = partsOf(read.pieces, "Drawing");
  if (parts.length === 0) throw new CannotOpen("No drawable shapes were found");

  const area = frame ?? around(parts.map(room));
  const wanted = read.size ?? { width: area.width, height: area.height };
  // The size the file asks for, as long as a page can be that large.
  let k = Math.min(wanted.width / area.width, wanted.height / area.height) || 1;
  const largest = Math.max(area.width, area.height) * k;
  if (largest > MAX_SIDE) k *= MAX_SIDE / largest;
  if (largest < 1) k *= 1 / largest;
  const page = {
    name,
    width: Math.max(1, Math.round(area.width * k)),
    height: Math.max(1, Math.round(area.height * k)),
    background: null,
    parts: parts.map((p) => scaled(shifted(p, -area.x, -area.y), k)),
  };
  for (const w of read.warnings) wasDropped(w) ? report.dropped(w) : report.changed(w);
  const gradients = Object.values(read.nodes).filter((n) => n.fillGradient).length;
  return {
    format: "svg",
    name,
    pages: [page],
    pictures,
    changes: report.changes(
      [page],
      [
        `${Object.values(read.nodes).filter((n) => n.type !== "group").length} shapes`.replace(
          /^1 shapes$/,
          "1 shape",
        ),
        ...(gradients ? [`${gradients} gradient${gradients === 1 ? "" : "s"}`] : []),
      ].filter((t) => !t.startsWith("0 ")),
    ),
  };
}

/** Everything `k` times as large. Drawings keep their own units and grow with their box. */
export function scaled<P extends Part>(part: P, k: number): P {
  if (Math.abs(k - 1) < 1e-9) return part;
  const { box, shadow, blur } = part;
  const look = {
    box: { x: box.x * k, y: box.y * k, width: box.width * k, height: box.height * k },
    ...(shadow && {
      shadow: { ...shadow, x: shadow.x * k, y: shadow.y * k, blur: shadow.blur * k },
    }),
    ...(blur !== undefined && { blur: blur * k }),
  };
  if (part.kind === "group") {
    return { ...part, ...look, children: part.children.map((c) => scaled(c, k)) };
  }
  if (part.kind === "text") {
    return {
      ...part,
      ...look,
      size: part.size * k,
      baseline: part.baseline * k,
      ...(part.stroke && { stroke: { ...part.stroke, width: part.stroke.width * k } }),
      ...(part.widths && { widths: part.widths.map((w) => w && w * k) }),
    };
  }
  return { ...part, ...look };
}
