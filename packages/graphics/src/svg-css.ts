/** The presentation values of an SVG: attributes, style sheets and inline styles, in that order. */
import type { XmlElement } from "./xml.ts";

export type Declarations = Record<string, string>;

export const STYLE_PROPS = [
  "fill",
  "stroke",
  "stroke-width",
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "color",
  "display",
  "visibility",
  "fill-rule",
  "clip-rule",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stop-color",
  "stop-opacity",
  "clip-path",
  "mask",
  "filter",
  "marker-start",
  "marker-mid",
  "marker-end",
  "mix-blend-mode",
  "font-size",
  "font-family",
  "font-weight",
  "font-style",
  "text-anchor",
  "text-decoration",
  "letter-spacing",
  "baseline-shift",
  "dominant-baseline",
  "writing-mode",
  "white-space",
] as const;
const KNOWN: ReadonlySet<string> = new Set(STYLE_PROPS);

const OWN = new Set([
  "opacity",
  "display",
  "stop-color",
  "stop-opacity",
  "clip-path",
  "mask",
  "filter",
  "mix-blend-mode",
  "baseline-shift",
]);
export const inherits = (prop: string) => !OWN.has(prop);

/** `font: italic 700 12px/1.2 "A B", serif` as the single values. A size without a unit is no size. */
function fontShorthand(value: string): Declarations {
  const m = /^(.*?)([\d.]+(?:px|pt|em|rem|mm|cm|in|pc|%))(?:\s*\/\s*[\d.]+[a-z%]*)?\s+(.+)$/i.exec(
    value.trim(),
  );
  if (!m) return {};
  const [, before = "", size = "", family = ""] = m;
  const weight = /\b(bold(?:er)?|lighter|[1-9]00)\b/i.exec(before)?.[1];
  return {
    "font-size": size,
    "font-family": family,
    "font-weight": weight ?? "normal",
    "font-style": /\b(?:italic|oblique)\b/i.test(before) ? "italic" : "normal",
  };
}

/** Splits at `;`, but not inside quotes or brackets. */
function* parts(text: string): Generator<string> {
  let from = 0;
  let quote = "";
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (c === ";" && depth === 0) {
      yield text.slice(from, i);
      from = i + 1;
    }
  }
  yield text.slice(from);
}

export function parseDeclarations(text: string): Declarations {
  const out: Declarations = {};
  for (const part of parts(text)) {
    const colon = part.indexOf(":");
    if (colon < 0) continue;
    const key = part.slice(0, colon).trim().toLowerCase();
    const value = part
      .slice(colon + 1)
      .replace(/!\s*important\s*$/i, "")
      .trim();
    if (!value) continue;
    if (key === "font") Object.assign(out, fontShorthand(value));
    else if (key === "text-decoration-line") out["text-decoration"] = value;
    else if (KNOWN.has(key)) out[key] = value;
  }
  return out;
}

interface Rule {
  tag: string | null;
  id: string | null;
  classes: string[];
  weight: number;
  declarations: Declarations;
}
const MAX_RULES = 5000;

/**
 * Element names, classes and ids, alone or joined (`text.big`). Selectors that ask for a place in
 * the tree or a state are left out and said so.
 */
export class StyleSheet {
  #byKey = new Map<string, Rule[]>();
  #count = 0;

  add(css: string, warn: (w: string) => void): void {
    const source = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--|-->/g, "");
    let rest = source;
    if (source.includes("@")) {
      warn("CSS at-rules were ignored");
      rest = withoutAtRules(source);
    }
    for (const text of rest.split("}")) {
      const brace = text.indexOf("{");
      if (brace < 0) continue;
      const declarations = parseDeclarations(text.slice(brace + 1));
      for (const selector of text.slice(0, brace).split(","))
        this.#rule(selector, declarations, warn);
    }
  }

  #rule(selector: string, declarations: Declarations, warn: (w: string) => void): void {
    const text = selector.trim().replace(/^svg\s+/i, "");
    const m = /^(\*|[a-z][\w-]*)?((?:[.#][A-Za-z_-][\w-]*)*)$/i.exec(text);
    if (!text || !m) {
      warn("Only simple class selectors in <style> are supported");
      return;
    }
    if (Object.keys(declarations).length === 0 || ++this.#count > MAX_RULES) return;
    const marks = m[2]?.match(/[.#][^.#]+/g) ?? [];
    const classes = marks.filter((s) => s[0] === ".").map((s) => s.slice(1));
    const id = marks.find((s) => s[0] === "#")?.slice(1) ?? null;
    const tag = m[1] && m[1] !== "*" ? m[1].toLowerCase() : null;
    const weight = ((id ? 1e4 : 0) + classes.length * 100 + (tag ? 1 : 0)) * 1e4 + this.#count;
    const key = id ? `#${id}` : classes[0] ? `.${classes[0]}` : (tag ?? "*");
    const list = this.#byKey.get(key) ?? [];
    list.push({ tag, id, classes, weight, declarations });
    this.#byKey.set(key, list);
  }

  of(el: XmlElement, tag: string): Declarations {
    if (this.#count === 0) return {};
    const own = (el.attrs.class ?? "").split(/\s+/).filter(Boolean);
    const keys = [
      "*",
      tag,
      ...own.map((c) => `.${c}`),
      ...(el.attrs.id ? [`#${el.attrs.id}`] : []),
    ];
    const found = keys
      .flatMap((key) => this.#byKey.get(key) ?? [])
      .filter(
        (r) =>
          (!r.tag || r.tag === tag) &&
          (!r.id || r.id === el.attrs.id) &&
          r.classes.every((c) => own.includes(c)),
      )
      .sort((a, b) => a.weight - b.weight);
    return Object.assign({}, ...found.map((r) => r.declarations));
  }
}

/** Cuts `@…;` and `@… { … }` out, whatever is nested in them. */
function withoutAtRules(css: string): string {
  let out = "";
  for (let i = 0; i < css.length; i++) {
    if (css[i] !== "@") {
      out += css[i];
      continue;
    }
    let depth = 0;
    for (; i < css.length; i++) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}" && --depth <= 0) break;
      else if (css[i] === ";" && depth === 0) break;
    }
  }
  return out;
}
