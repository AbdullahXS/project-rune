/**
 * Lengths and scales as people write them. Everything is kept in millimetres; an inch is exactly
 * 25.4 mm, so no unit loses anything on the way in or out.
 */
import type { DraftSheet, DraftUnit } from "@rune/document";

export const MM: Record<DraftUnit, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };

const NAMES: Record<string, number> = {
  mm: 1,
  cm: 10,
  dm: 100,
  m: 1000,
  km: 1e6,
  in: 25.4,
  inch: 25.4,
  inches: 25.4,
  '"': 25.4,
  "″": 25.4,
  "”": 25.4,
  ft: 304.8,
  foot: 304.8,
  feet: 304.8,
  "'": 304.8,
  "′": 304.8,
  "’": 304.8,
  yd: 914.4,
  pt: 25.4 / 72,
};
const FRACTIONS: Record<string, number> = {
  "¼": 1 / 4,
  "½": 1 / 2,
  "¾": 3 / 4,
  "⅛": 1 / 8,
  "⅜": 3 / 8,
  "⅝": 5 / 8,
  "⅞": 7 / 8,
};

/** A value on its way through a sum: `d` counts lengths, 0 for a plain number. */
interface Term {
  n: number;
  d: number;
}

type Token = { k: "n"; n: number } | { k: "u"; mm: number } | { k: "o"; o: string };

function tokens(text: string): Token[] | null {
  const out: Token[] = [];
  const re =
    /\s*(?:(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d{1,2}))?|([a-z]+|['"′″’”])|([¼½¾⅛⅜⅝⅞])|([-+*/()×÷−]))/giy;
  let at = 0;
  while (at < text.length) {
    if (/^\s*$/.test(text.slice(at))) break;
    re.lastIndex = at;
    const m = re.exec(text);
    if (!m || out.length > 200) return null;
    at = re.lastIndex;
    if (m[1] !== undefined) out.push({ k: "n", n: Number(m[1]) * 10 ** Number(m[2] ?? 0) });
    else if (m[3] !== undefined) {
      const word = m[3].toLowerCase();
      if (word === "x") out.push({ k: "o", o: "*" });
      else if (Object.hasOwn(NAMES, word)) out.push({ k: "u", mm: NAMES[word] as number });
      else return null;
    } else if (m[4]) out.push({ k: "n", n: FRACTIONS[m[4]] as number });
    else {
      const o = m[5] as string;
      out.push({ k: "o", o: o === "×" ? "*" : o === "÷" ? "/" : o === "−" ? "-" : o });
    }
  }
  return out;
}

/**
 * Millimetres for what was typed, or null when it makes no sense. Knows units and sums in any mix:
 * `2ft 3in`, `1' 6 1/2"`, `120/3mm`, `(2m - 40) / 3`, `3 × 600`. A number without a unit is in
 * `unit`; after feet it is in inches. A comma is a decimal point unless it groups thousands.
 */
export function parseLength(text: string, unit: DraftUnit): number | null {
  return evaluate(text, MM[unit]);
}

/** Degrees: `45`, `45°`, `360/7`, `12°30'` (degrees and minutes). */
export function parseAngle(text: string): number | null {
  const dms =
    /^\s*(-?)(\d+(?:[.,]\d+)?)\s*(?:°|deg|d)\s*(\d+(?:[.,]\d+)?)\s*['′’]\s*(?:(\d+(?:[.,]\d+)?)\s*["″”])?\s*$/i.exec(
      text,
    );
  if (dms) {
    const n = (s: string | undefined) => Number((s ?? "0").replace(",", "."));
    return (dms[1] ? -1 : 1) * (n(dms[2]) + n(dms[3]) / 60 + n(dms[4]) / 3600);
  }
  return evaluate(text.replace(/°|deg\b/gi, " "), 1);
}

export const parseNumber = (text: string): number | null => evaluate(text, 1);

function evaluate(raw: string, perUnit: number): number | null {
  if (raw.length > 200) return null;
  const text = raw
    .trim()
    // The dash of 2'-3" joins feet and inches; with spaces around it, it subtracts.
    .replace(/(['′’]|ft)-(?=[\d.¼½¾⅛⅜⅝⅞])/gi, "$1 ")
    // 1,250.5 and 1,250,000 group thousands; 2,5 is two and a half.
    .replace(/\d{1,3}(?:(?:,\d{3}){2,}(?:\.\d+)?|(?:,\d{3})+\.\d+)(?!\d)/g, (s) =>
      s.replaceAll(",", ""),
    )
    .replace(/(\d),(\d)/g, "$1.$2");
  const list = tokens(text);
  if (!list || list.length === 0) return null;
  let i = 0;
  const op = (o: string) => {
    const t = list[i];
    if (t?.k !== "o" || t.o !== o) return false;
    i++;
    return true;
  };

  /** `2ft 3in`, `1 1/2in`, `3`: numbers written next to each other add up. */
  const literal = (): Term | null => {
    let sum = 0;
    let measured = false;
    let feet = false;
    let any = false;
    while (list[i]?.k === "n") {
      let n = (list[i++] as { n: number }).n;
      // A whole number and a fraction, or a fraction in front of a unit: 6 1/2", 3/4in.
      const whole = n;
      const next = list[i];
      const isFraction = (at: number) => {
        const [a, slash, b, after] = [list[at], list[at + 1], list[at + 2], list[at + 3]];
        return (
          a?.k === "n" &&
          slash?.k === "o" &&
          slash.o === "/" &&
          b?.k === "n" &&
          Number.isInteger(a.n) &&
          [2, 4, 8, 16, 32, 64, 128].includes(b.n) &&
          a.n < b.n &&
          (after?.k === "u" ? after.mm === 25.4 : feet || perUnit === 25.4 || perUnit === 304.8)
        );
      };
      if (next?.k === "n" && Number.isInteger(whole)) {
        if (next.n < 1) {
          n += next.n;
          i++;
        } else if (isFraction(i)) {
          n += next.n / (list[i + 2] as { n: number }).n;
          i += 3;
        }
      } else if (feet && isFraction(i - 1)) {
        n = whole / (list[i + 1] as { n: number }).n;
        i += 2;
      }
      const u = list[i];
      if (u?.k === "u") {
        i++;
        sum += n * u.mm;
        measured = true;
        feet = u.mm === 304.8;
      } else if (any) {
        // Only inches may be left unnamed, after feet.
        if (!feet) return null;
        sum += n * 25.4;
        feet = false;
      } else if (list[i]?.k === "n") return null;
      else return { n, d: 0 };
      any = true;
    }
    return any ? { n: sum, d: measured ? 1 : 0 } : null;
  };

  const unary = (): Term | null => {
    if (op("-")) {
      const t = unary();
      return t && { n: -t.n, d: t.d };
    }
    if (op("+")) return unary();
    let t: Term | null;
    if (op("(")) {
      t = sum();
      if (!t || !op(")")) return null;
    } else t = literal();
    if (!t) return null;
    const u = list[i];
    if (u?.k === "u" && t.d === 0) {
      i++;
      t = { n: t.n * u.mm, d: 1 };
    }
    return t;
  };
  const product = (): Term | null => {
    let left = unary();
    while (left) {
      const times = op("*");
      if (!times && !op("/")) return left;
      const from = i;
      let right = unary();
      if (!right) return null;
      if (!times && left.d === 0 && right.d === 1 && list[i - 1]?.k === "u" && i - from === 2) {
        // 120/3mm: the unit belongs to the whole quotient, as people mean it.
        const mm = (list[i - 1] as { mm: number }).mm;
        left = { n: left.n * mm, d: 1 };
        right = { n: right.n / mm, d: 0 };
      }
      if (!times && right.n === 0) return null;
      const d: number = times ? left.d + right.d : left.d - right.d;
      if (d < 0 || d > 1) return null;
      left = { n: times ? left.n * right.n : left.n / right.n, d };
    }
    return left;
  };
  function sum(): Term | null {
    let left = product();
    while (left) {
      const plus = op("+");
      if (!plus && !op("-")) return left;
      const right = product();
      if (!right) return null;
      // A plain number beside a length is in the drawing's unit.
      const d = Math.max(left.d, right.d);
      const l: number = left.d === d ? left.n : left.n * perUnit;
      const r: number = right.d === d ? right.n : right.n * perUnit;
      left = { n: plus ? l + r : l - r, d };
    }
    return left;
  }

  const result = sum();
  if (!result || i < list.length) return null;
  const mm = result.d === 1 ? result.n : result.n * perUnit;
  return Number.isFinite(mm) ? mm : null;
}

export type Shown = Pick<DraftSheet, "unit" | "precision">;

const trimZeros = (s: string) => (s.includes(".") ? s.replace(/\.?0+$/, "") : s);

function fraction(inches: number, power: number): string {
  const parts = 2 ** power;
  const n = Math.round(inches * parts);
  const whole = Math.floor(n / parts);
  let top = n % parts;
  let bottom = parts;
  if (top === 0) return String(whole);
  while (top % 2 === 0) {
    top /= 2;
    bottom /= 2;
  }
  return whole > 0 ? `${whole} ${top}/${bottom}` : `${top}/${bottom}`;
}

/** A length as it stands in a dimension: `2'-3 1/2"` or `1250.5`, with the unit only on request. */
export function formatLength(mm: number, shown: Shown, named = false): string {
  const sign = mm < 0 ? "-" : "";
  const abs = Math.abs(mm);
  if (shown.unit === "ft" || shown.unit === "in") {
    const parts = 2 ** shown.precision;
    // Rounded first, so that 11.99 in becomes a foot and not 0'-12".
    const inches = Math.round((abs / 25.4) * parts) / parts;
    const minus = inches === 0 ? "" : sign;
    if (shown.unit === "in") return `${minus}${fraction(inches, shown.precision)}"`;
    const feet = Math.floor(inches / 12);
    return `${minus}${feet}'-${fraction(inches - feet * 12, shown.precision)}"`;
  }
  const n = trimZeros((abs / MM[shown.unit]).toFixed(shown.precision));
  return `${n === "0" ? "" : sign}${n}${named ? ` ${shown.unit}` : ""}`;
}

/** For a field: enough digits that typing the text back gives the same length. */
export function editLength(mm: number, unit: DraftUnit): string {
  if (unit === "ft") {
    const inches = Math.abs(mm) / 25.4;
    const feet = Math.floor(inches / 12 + 1e-9);
    const rest = exact(Math.max(0, inches - feet * 12));
    return `${mm < 0 ? "-(" : ""}${feet}ft${rest === "0" ? "" : ` ${rest}in`}${mm < 0 ? ")" : ""}`;
  }
  return exact(mm / MM[unit]);
}
const exact = (n: number) => {
  const s = trimZeros(n.toFixed(6));
  return s === "-0" ? "0" : s;
};

export function formatArea(mm2: number, shown: Shown): string {
  const [per, name, digits] =
    shown.unit === "mm" || shown.unit === "cm"
      ? mm2 >= 1e6
        ? [1e6, "m²", 2]
        : mm2 >= 1e4 || shown.unit === "cm"
          ? [100, "cm²", 2]
          : [1, "mm²", 2]
      : shown.unit === "m"
        ? [1e6, "m²", 2]
        : shown.unit === "ft"
          ? [304.8 ** 2, "sq ft", 2]
          : [25.4 ** 2, "sq in", 2];
  return `${trimZeros((mm2 / per).toFixed(Math.max(digits, shown.unit === "m" ? shown.precision : 0)))} ${name}`;
}

export const formatAngle = (degrees: number, places = 2): string =>
  `${trimZeros((Math.abs(degrees) < 0.5 * 10 ** -places ? 0 : degrees).toFixed(places))}°`;

export const SCALES = {
  metric: [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 25, 50, 75, 100, 200, 250, 500, 1000, 1250, 2500],
  /** Inches of paper for one foot. */
  imperial: [3, 1.5, 1, 3 / 4, 1 / 2, 3 / 8, 1 / 4, 3 / 16, 1 / 8, 1 / 16].map((n) => 12 / n),
} as const;

export function formatScale(scale: number, unit: DraftUnit = "mm"): string {
  if ((unit === "ft" || unit === "in") && scale > 1) {
    const paper = 12 / scale;
    const text = fraction(paper, 6);
    if (Math.abs(paper * 64 - Math.round(paper * 64)) < 1e-9) return `${text}" = 1'-0"`;
  }
  return scale >= 1 ? `1:${trimZeros(scale.toFixed(4))}` : `${trimZeros((1 / scale).toFixed(4))}:1`;
}

/** `1:50`, `2:1`, `1/4" = 1'`, or just `50`. */
export function parseScale(text: string): number | null {
  const sides = text.split(/[:=]/);
  if (sides.length > 2) return null;
  const value = (s: string) => evaluate(s, 1);
  const [a, b] = [value(sides[0] ?? ""), sides.length === 2 ? value(sides[1] ?? "") : 1];
  if (!a || !b || a <= 0 || b <= 0) return null;
  // Inches against feet divide unevenly: 48, not 48.00000000000001.
  const scale = Number((sides.length === 2 ? b / a : a).toPrecision(12));
  return scale >= 1e-4 && scale <= 1e6 ? scale : null;
}

/** CSS pixels, 96 to the inch: what browsers, the PDF export and Rune's own print sizes use. */
export const PX_PER_MM = 96 / 25.4;
/** Pixels of artwork for one millimetre of the real thing. */
export const pxPerReal = (scale: number): number => PX_PER_MM / scale;
