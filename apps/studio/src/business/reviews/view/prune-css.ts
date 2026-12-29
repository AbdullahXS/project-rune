/** Takes out of a stylesheet what a drawn page does not use, so that it says nothing else. */

interface Rule {
  head: string;
  /** Declarations, or the rules inside. */
  body: string | Rule[];
}

const NESTED = /^@(media|supports|container|layer)\b/;

/** Index after the bracket that closes the one at `open`; strings may hold any sign. */
function closing(css: string, open: number): number {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    const c = css[i] as string;
    if (c === "\\") i++;
    else if (c === '"' || c === "'") {
      for (i++; i < css.length && css[i] !== c; i++) if (css[i] === "\\") i++;
    } else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i + 1;
  }
  return css.length;
}

export function parseRules(css: string): Rule[] {
  const out: Rule[] = [];
  let at = 0;
  while (at < css.length) {
    const open = css.indexOf("{", at);
    if (open < 0) break;
    const head = css.slice(at, open).trim();
    const end = closing(css, open);
    const inner = css.slice(open + 1, end - 1);
    out.push({ head, body: NESTED.test(head) ? parseRules(inner) : inner });
    at = end;
  }
  return out;
}

/** Declarations of a rule, apart; a semicolon in a string or an address does not divide. */
export function declarations(body: string): string[] {
  const out: string[] = [];
  let from = 0;
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i] as string;
    if (c === "\\") i++;
    else if (c === '"' || c === "'") {
      for (i++; i < body.length && body[i] !== c; i++) if (body[i] === "\\") i++;
    } else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === ";" && depth === 0) {
      out.push(body.slice(from, i));
      from = i + 1;
    }
  }
  out.push(body.slice(from));
  return out.map((d) => d.trim()).filter(Boolean);
}

export interface Used {
  /** Whether anything on the page has this selector, whatever it is doing at the moment. */
  selector: (selector: string) => boolean;
  /** Whether the page is drawn under this condition. */
  media: (query: string) => boolean;
  families: ReadonlySet<string>;
  /** Markup that can name custom properties as well. */
  markup: string;
}

/** Things that come and go while somebody looks do not decide whether a rule is used. */
const PASSING =
  /::?(?:hover|focus-visible|focus-within|focus|active|visited|before|after|marker|placeholder|selection|first-letter|first-line)\b/g;

const write = (rules: Rule[]): string =>
  rules.map((r) => `${r.head}{${typeof r.body === "string" ? r.body : write(r.body)}}`).join("\n");

function keep(rules: Rule[], used: Used): Rule[] {
  return rules.flatMap((rule): Rule[] => {
    const { head, body } = rule;
    if (typeof body !== "string") {
      const query = /^@media\s+(.*)$/s.exec(head)?.[1];
      if (query?.includes("width") && !used.media(query)) return [];
      const inner = keep(body, used);
      return inner.length ? [{ head, body: inner }] : [];
    }
    if (head.startsWith("@font-face")) {
      const family = /font-family:\s*["']?([^"';]+)/.exec(body)?.[1]?.trim();
      return family && used.families.has(family) ? [rule] : [];
    }
    if (head.startsWith("@")) return [rule];
    const parts = head.split(/,(?![^(]*\))/).map((s) => s.trim());
    const left = parts.filter((s) => used.selector(s.replace(PASSING, "") || "*"));
    return left.length ? [{ head: left.join(","), body }] : [];
  });
}

const NAMES = /var\(\s*(--[\w-]+)/g;

export function pruneCss(css: string, used: Used): string {
  let rules = keep(parseRules(css), used);
  // A keyframe or a custom property may be named only by one that nothing names.
  for (;;) {
    const text = write(rules);
    const named = new Set([...`${text}${used.markup}`.matchAll(NAMES)].map((m) => m[1] as string));
    const tidy = (list: Rule[]): Rule[] =>
      list.flatMap((r): Rule[] => {
        if (typeof r.body !== "string") {
          const inner = tidy(r.body);
          return inner.length ? [{ head: r.head, body: inner }] : [];
        }
        const frames = /^@(?:-webkit-)?keyframes\s+(\S+)/.exec(r.head)?.[1];
        if (frames) {
          const uses = text.split(frames).length - 1;
          return uses > 1 ? [r] : [];
        }
        if (r.head.startsWith("@")) return [r];
        const body = declarations(r.body).filter((d) => {
          const own = /^(--[\w-]+)\s*:/.exec(d)?.[1];
          return !own || named.has(own);
        });
        return body.length ? [{ head: r.head, body: `${body.join(";")};` }] : [];
      });
    rules = tidy(rules);
    if (write(rules).length >= text.length) return write(rules);
  }
}
