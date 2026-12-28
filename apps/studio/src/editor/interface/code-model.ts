/** What a developer needs to build a selection: sizes, CSS and the tokens behind it. */
import { compileNodeCss, modeDeclarations, nodeClass, pageNodeIds } from "@rune/compiler";
import {
  dnaAt,
  type RuneDocument,
  type RuneNode,
  resolveToken,
  type VisualDNA,
} from "@rune/document";
import type { LayoutBox } from "../bridge.ts";
import type { Rect } from "../geometry/rect.ts";

/** Class names people can read: `.card-title` in place of `.r-n_ab12cd`. */
export function classNames(nodes: readonly RuneNode[]): Map<string, string> {
  const out = new Map<string, string>();
  const taken = new Set<string>();
  for (const node of nodes) {
    const base =
      (node.name ?? node.type)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^[-\d]+|-+$/g, "")
        .slice(0, 40) || node.type;
    let name = base;
    for (let i = 2; taken.has(name); i++) name = `${base}-${i}`;
    taken.add(name);
    out.set(node.id, name);
  }
  return out;
}

/** One declaration on each line. Strings and brackets keep what is in them. */
export function prettyCss(css: string): string {
  let out = "";
  let depth = 0;
  let round = 0;
  let quote = "";
  const line = () => `\n${"  ".repeat(depth)}`;
  for (const c of css.replace(/\n+/g, "")) {
    if (quote) {
      out += c;
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") {
      quote = c;
      out += c;
    } else if (c === "(" || c === ")") {
      round += c === "(" ? 1 : -1;
      out += c;
    } else if (round > 0) out += c;
    else if (c === "{") {
      depth++;
      out = `${out.trimEnd()} {${line()}`;
    } else if (c === "}") {
      depth--;
      out = `${out.trimEnd()}${line()}}\n${"  ".repeat(depth)}`;
    } else if (c === ";") out += `;${line()}`;
    else if (c === ":" && depth > 0 && !/[:&]\w*$/.test(out)) out += ": ";
    else out += c;
  }
  return out
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

export function cssOf(doc: RuneDocument, nodes: readonly RuneNode[]): string {
  const names = classNames(nodes);
  return nodes
    .map((node) => {
      const css = compileNodeCss(node, {
        breakpoints: doc.settings.breakpoints,
        node: (id) => doc.nodes[id],
        modes: (n) => modeDeclarations(doc, n),
        assetUrl: (id) => `assets/${(doc.assets[id]?.name ?? id).replace(/[^\w.-]+/g, "-")}`,
        assetSize: (id) => {
          const asset = doc.assets[id];
          return asset?.kind === "image" ? asset.storage : undefined;
        },
      });
      return prettyCss(css.replaceAll(nodeClass(node.id), names.get(node.id) as string));
    })
    .filter(Boolean)
    .join("\n\n");
}

export interface UsedToken {
  path: string;
  value: string;
  swatch?: string;
}

function tokenValue(dna: VisualDNA, path: string): Omit<UsedToken, "path"> {
  const [group = "", key = ""] = path.split(/\.(.*)/s);
  if (group === "color") {
    const value = dna.color[key]?.value ?? "";
    return { value, swatch: value };
  }
  if (group === "space" || group === "radius") return { value: `${dna[group][key]}px` };
  if (group === "font") return { value: dna.font[key]?.family ?? "" };
  if (group === "text") {
    const t = dna.text[key];
    return {
      value: t ? `${dna.font[t.font]?.family ?? ""} ${t.weight}, ${t.size}/${t.lineHeight}` : "",
    };
  }
  if (group === "duration") return { value: `${dna.duration[key]}ms` };
  if (group === "shadow") {
    return {
      value: (dna.shadow[key] ?? []).map((s) => `${s.x} ${s.y} ${s.blur} ${s.spread}`).join(", "),
    };
  }
  const other = resolveToken(dna, path);
  return { value: typeof other === "string" ? other : JSON.stringify(other) };
}

/** Every token that the elements use, with the value it has in the modes where they are. */
export function tokensOf(doc: RuneDocument, nodes: readonly RuneNode[]): UsedToken[] {
  const out = new Map<string, UsedToken>();
  for (const node of nodes) {
    const dna = dnaAt(doc, node.id);
    const find = (value: unknown, key = ""): void => {
      if (Array.isArray(value)) for (const v of value) find(v);
      else if (typeof value === "object" && value !== null) {
        const { token } = value as { token?: unknown };
        if (typeof token === "string" && resolveToken(dna, token) !== undefined) {
          const shown = tokenValue(dna, token);
          out.set(`${token} ${shown.value}`, { path: token, ...shown });
        } else for (const [k, v] of Object.entries(value)) find(v, k);
      } else if (key === "textStyle" && typeof value === "string" && dna.text[value]) {
        out.set(`text.${value}`, { path: `text.${value}`, ...tokenValue(dna, `text.${value}`) });
      }
    };
    find(node.style);
  }
  return [...out.values()].sort((a, b) => (a.path < b.path ? -1 : 1));
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`;
const sides = (values: string[]) => {
  const [t, r, b, l] = values;
  if (t === b && r === l) return t === r ? t : `${t} ${r}`;
  return values.join(" ");
};

/** Sizes as they are on the canvas, and not only as they were asked for. */
export function measurements(
  rect: Rect,
  box: LayoutBox | null,
  parent: Rect | null,
  style: Pick<CSSStyleDeclaration, "getPropertyValue"> | null,
): [string, string][] {
  const out: [string, string][] = [
    ["Width", px(rect.w)],
    ["Height", px(rect.h)],
  ];
  if (parent) {
    out.push(["From left", px(rect.x - parent.x)], ["From top", px(rect.y - parent.y)]);
    out.push(["To right", px(parent.x + parent.w - rect.x - rect.w)]);
    out.push(["To bottom", px(parent.y + parent.h - rect.y - rect.h)]);
  } else if (box) out.push(["Left", px(box.left)], ["Top", px(box.top)]);
  if (style) {
    const four = (name: string) =>
      sides(["top", "right", "bottom", "left"].map((s) => style.getPropertyValue(`${name}-${s}`)));
    const padding = four("padding");
    const margin = four("margin");
    if (padding && padding !== "0px") out.push(["Padding", padding]);
    if (margin && margin !== "0px") out.push(["Margin", margin]);
    const gap = style.getPropertyValue("gap");
    if (gap && gap !== "normal" && gap !== "0px") out.push(["Gap", gap]);
    const radius = style.getPropertyValue("border-radius");
    if (radius && radius !== "0px") out.push(["Corners", radius]);
  }
  return out;
}

/** The empty space between two elements. Null in a direction where they overlap. */
export function between(a: Rect, b: Rect): { across: number | null; down: number | null } {
  const across = Math.max(b.x - a.x - a.w, a.x - b.x - b.w);
  const down = Math.max(b.y - a.y - a.h, a.y - b.y - b.h);
  return { across: across >= 0 ? across : null, down: down >= 0 ? down : null };
}

/** A whole tree, in the order in which its rules must stand. */
export function withInside(doc: RuneDocument, id: string): RuneNode[] {
  return pageNodeIds(doc, [], [id])
    .reverse()
    .flatMap((n) => doc.nodes[n] ?? []);
}
