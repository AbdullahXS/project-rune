/** Numbers and dates of a spreadsheet, written as Excel shows them. */

/** Formats that Excel knows by number and does not write down. */
const KNOWN: Record<number, string> = {
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  9: "0%",
  10: "0.00%",
  14: "yyyy-mm-dd",
  15: "d-mmm-yy",
  16: "d-mmm",
  17: "mmm-yy",
  18: "h:mm AM/PM",
  19: "h:mm:ss AM/PM",
  20: "h:mm",
  21: "h:mm:ss",
  22: "yyyy-mm-dd h:mm",
  37: "#,##0",
  38: "#,##0",
  39: "#,##0.00",
  40: "#,##0.00",
  45: "mm:ss",
  46: "[h]:mm:ss",
  47: "mm:ss",
  49: "@",
};

const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );
const DAYS = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");

/** As many figures as Excel keeps, without the noise of the last binary ones. */
const general = (value: number) => {
  const short = Number(value.toPrecision(15));
  const size = Math.abs(short);
  if (size !== 0 && (size >= 1e15 || size < 1e-9)) return short.toExponential().replace("e", "E");
  return size < 1e-6 ? short.toFixed(15).replace(/0+$/, "") : String(short);
};

type Token = { kind: "text" | "code"; value: string };

/** Splits a format into what is written as it stands and what stands for something. */
function tokens(code: string): Token[] {
  const out: Token[] = [];
  const add = (kind: Token["kind"], value: string) => {
    const last = out.at(-1);
    if (last && last.kind === kind && kind === "text") last.value += value;
    else out.push({ kind, value });
  };
  for (let i = 0; i < code.length; i++) {
    const c = code[i]!;
    if (c === '"') {
      const end = code.indexOf('"', i + 1);
      add("text", code.slice(i + 1, end < 0 ? undefined : end));
      if (end < 0) break;
      i = end;
    } else if (c === "\\") add("text", code[++i] ?? "");
    else if (c === "_") {
      // Room as wide as the next character.
      i++;
    } else if (c === "*") i++;
    else if (c === "[") {
      const end = code.indexOf("]", i);
      if (end < 0) break;
      const inside = code.slice(i + 1, end);
      const money = /^\$([^-]*)/.exec(inside)?.[1];
      if (money) add("text", money);
      else if (/^(h+|m+|s+)$/i.test(inside)) add("code", `[${inside.toLowerCase()}]`);
      i = end;
    } else {
      const same = /^(y+|m+|d+|h+|s+|AM\/PM|A\/P|General|[0#?]+)/i.exec(code.slice(i))?.[0];
      if (same) {
        add("code", same);
        i += same.length - 1;
      } else add(/[.,%Ee/]/.test(c) ? "code" : "text", c);
    }
  }
  return out;
}

const isDate = (parts: readonly Token[]) =>
  parts.some((t) => t.kind === "code" && /^(\[?[hms]+\]?|y+|d+)$/i.test(t.value));

function writeDate(value: number, parts: readonly Token[], from1904: boolean): string | null {
  // Excel counts days, and believes that there was a 29 February 1900.
  const days = from1904 ? value + 1462 : value;
  if (days < 0 || days > 2_958_466) return null;
  const seconds = Math.round(days * 86_400);
  const date = new Date((seconds - (days < 60 ? 25_568 : 25_569) * 86_400) * 1000);
  const half = parts.some((t) => t.kind === "code" && /^(AM\/PM|A\/P)$/i.test(t.value));
  const hours = date.getUTCHours();
  const two = (n: number, length: number) => (length > 1 ? String(n).padStart(2, "0") : String(n));
  let out = "";
  let lastHours = false;
  parts.forEach((t, i) => {
    if (t.kind === "text") {
      out += t.value;
      return;
    }
    const code = t.value.toLowerCase();
    const size = code.length;
    const next = parts.slice(i + 1).find((p) => p.kind === "code" && /^[a-z[]/i.test(p.value));
    if (code[0] === "y") {
      const year = date.getUTCFullYear();
      out += size > 2 ? year : two(year % 100, 2);
    } else if (code[0] === "d") {
      const day = DAYS[date.getUTCDay()]!;
      out += size > 3 ? day : size === 3 ? day.slice(0, 3) : two(date.getUTCDate(), size);
    } else if (code[0] === "m" && (lastHours || next?.value.toLowerCase()[0] === "s")) {
      out += two(date.getUTCMinutes(), size);
    } else if (code[0] === "m") {
      const month = MONTHS[date.getUTCMonth()]!;
      out +=
        size === 5
          ? month[0]
          : size === 4
            ? month
            : size === 3
              ? month.slice(0, 3)
              : two(date.getUTCMonth() + 1, size);
    } else if (code[0] === "h") out += two(half ? hours % 12 || 12 : hours, size);
    else if (code[0] === "s") out += two(date.getUTCSeconds(), size);
    else if (code.startsWith("[h")) out += Math.floor(seconds / 3600);
    else if (code.startsWith("[m")) out += Math.floor(seconds / 60);
    else if (code.startsWith("[s")) out += seconds;
    else if (code === "am/pm") out += hours < 12 ? "AM" : "PM";
    else if (code === "a/p") out += hours < 12 ? "A" : "P";
    else if (/^[.,/]$/.test(code)) out += code;
    lastHours = /^\[?h/.test(code);
  });
  return out.trim();
}

function writeNumber(value: number, parts: readonly Token[]): string {
  const codes = parts.filter((t) => t.kind === "code").map((t) => t.value);
  if (codes.some((c) => /^general$/i.test(c))) {
    return parts.map((t) => (t.kind === "text" ? t.value : general(value))).join("");
  }
  // Scientific numbers and fractions keep their plain value: it is still the right one.
  if (codes.some((c) => /^[Ee/]$/.test(c))) return general(value);
  const first = parts.findIndex((t) => t.kind === "code" && /^[0#?.]/.test(t.value));
  if (first < 0) return parts.map((t) => (t.kind === "text" ? t.value : "")).join("");
  let last = first;
  parts.forEach((t, i) => {
    if (t.kind === "code" && /^[0#?.]/.test(t.value)) last = i;
  });
  const inside = parts
    .slice(first, last + 1)
    .filter((t) => t.kind === "code")
    .map((t) => t.value);
  const dot = inside.indexOf(".");
  const whole = (dot < 0 ? inside : inside.slice(0, dot)).join("");
  const rest =
    dot < 0
      ? ""
      : inside
          .slice(dot + 1)
          .join("")
          .replace(/[^0#?]/g, "");
  // Commas behind the last figure divide by a thousand each.
  let thousands = 0;
  while (parts[last + 1 + thousands]?.value === ",") thousands++;
  const percent = codes.filter((c) => c === "%").length;
  const scaled = (Math.abs(value) * 100 ** percent) / 1000 ** thousands;
  if (scaled >= 1e21) return general(value);
  let [figures = "0", decimals = ""] = Number(scaled.toPrecision(15))
    .toFixed(Math.min(20, rest.length))
    .split(".");
  const least = rest.lastIndexOf("0") + 1;
  while (decimals.length > least && decimals.endsWith("0")) decimals = decimals.slice(0, -1);
  const zeros = whole.replace(/[^0]/g, "").length;
  figures = figures === "0" && zeros === 0 ? "" : figures.padStart(zeros, "0");
  if (whole.includes(",")) figures = figures.replace(/\B(?=(\d{3})+$)/g, ",");
  const number = decimals || (dot >= 0 && least > 0) ? `${figures}.${decimals}` : figures;
  let done = false;
  return parts
    .map((t, i) => {
      if (i >= first && i <= last) {
        const now = done ? "" : number;
        done = true;
        // Words in the middle of a number, as in telephone numbers, are kept behind it.
        return now + (t.kind === "text" ? t.value : "");
      }
      return t.kind === "text" ? t.value : t.value === "%" ? "%" : "";
    })
    .join("")
    .trim();
}

/** `format` is a code such as `0.00`, or `#14` for one of the formats Excel knows by number. */
export function formatCell(value: number, format: string, from1904 = false): string {
  if (!Number.isFinite(value)) return "";
  const known = /^#(\d+)$/.exec(format);
  const code = known ? (KNOWN[Number(known[1])] ?? "General") : format;
  if (!code || /^general$/i.test(code) || code === "@") return general(value);
  const sections = splitSections(code);
  // Up to three sections: above zero, below it, and zero itself.
  const below = value < 0 && sections.length > 1;
  const section =
    value === 0 && sections.length > 2 ? sections[2]! : below ? sections[1]! : sections[0]!;
  const parts = tokens(section);
  if (isDate(parts)) return writeDate(value, parts, from1904) ?? general(value);
  const text = writeNumber(value, parts);
  // A second section says itself how a minus looks.
  return value < 0 && !below && /[1-9]/.test(text) ? `-${text}` : text;
}

function splitSections(code: string): string[] {
  const out: string[] = [""];
  let quoted = false;
  for (let i = 0; i < code.length; i++) {
    const c = code[i]!;
    if (c === "\\" && !quoted) {
      out[out.length - 1] += c + (code[++i] ?? "");
      continue;
    }
    if (c === '"') quoted = !quoted;
    if (c === ";" && !quoted) out.push("");
    else out[out.length - 1] += c;
  }
  return out;
}
