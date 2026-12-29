/** Two changes to one text, put together. A number keeps characters, `del` drops them. */
type Part = number | string | { del: number };
type TextChange = Part[];

const size = (p: Part) => (typeof p === "number" ? p : typeof p === "string" ? p.length : p.del);

function push(out: TextChange, part: Part): void {
  if (size(part) === 0) return;
  const last = out.at(-1);
  if (typeof part === "number" && typeof last === "number") out[out.length - 1] = last + part;
  else if (typeof part === "string" && typeof last === "string") out[out.length - 1] = last + part;
  else if (typeof part === "object" && typeof last === "object") last.del += part.del;
  else out.push(typeof part === "object" ? { ...part } : part);
}

/** Words and the spaces between them, so that whole words are kept, dropped and added. */
const pieces = (text: string) => text.match(/\S+|\s+/g) ?? [];
/** Above this many pairs of words only the changed stretch in the middle is looked at as one. */
const MOST_PAIRS = 1_000_000;

/** What turns `from` into `to`, word by word. */
function textChange(from: string, to: string): TextChange {
  const a = pieces(from);
  const b = pieces(to);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  const most = Math.min(a.length, b.length) - start;
  while (end < most && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  const out: TextChange = [];
  push(out, a.slice(0, start).join("").length);
  if (x.length * y.length > MOST_PAIRS) {
    push(out, { del: x.join("").length });
    push(out, y.join(""));
  } else {
    // The longest run of common words, from the end. A word counts for more than a space.
    const width = y.length + 1;
    const common = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) {
        common[i * width + j] =
          x[i] === y[j]
            ? (common[(i + 1) * width + j + 1] as number) + ((x[i] as string).trim() ? 8 : 1)
            : Math.max(common[(i + 1) * width + j] as number, common[i * width + j + 1] as number);
      }
    }
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      const [p, q] = [x[i], y[j]];
      if (p !== undefined && p === q) {
        push(out, p.length);
        i++;
        j++;
      } else if (
        p !== undefined &&
        (q === undefined ||
          (common[(i + 1) * width + j] as number) >= (common[i * width + j + 1] as number))
      ) {
        push(out, { del: p.length });
        i++;
      } else {
        push(out, q as string);
        j++;
      }
    }
  }
  push(out, a.slice(a.length - end).join("").length);
  return out;
}

function applyText(text: string, change: TextChange): string {
  let at = 0;
  let out = "";
  const add = (more: string) => {
    // Pieces are whole words, so two that meet here had a space between them.
    out += /\S$/.test(out) && /^\S/.test(more) ? ` ${more}` : more;
  };
  for (const part of change) {
    if (typeof part === "string") add(part);
    else {
      if (typeof part === "number") add(text.slice(at, at + part));
      at += size(part);
    }
  }
  add(text.slice(at));
  return out;
}

/** `b` as it has to be on a text that `a` has changed already. */
function after(a: TextChange, b: TextChange): TextChange {
  const left = [...a];
  const right = [...b];
  const out: TextChange = [];
  while (left.length > 0 || right.length > 0) {
    const x = left[0];
    const y = right[0];
    if (typeof x === "string" && typeof y === "string") {
      // Both wrote the same there: once is enough.
      const [p, q] = [pieces(x), pieces(y)];
      const most = Math.min(p.length, q.length);
      if (p.slice(0, most).join("") === q.slice(0, most).join("")) {
        push(out, x.length);
        push(out, q.slice(most).join(""));
        left.shift();
        right.shift();
        continue;
      }
    }
    if (typeof x === "string") {
      push(out, x.length);
      left.shift();
      continue;
    }
    if (typeof y === "string") {
      push(out, y);
      right.shift();
      continue;
    }
    if (x === undefined || y === undefined) {
      if (y !== undefined) push(out, y);
      left.shift();
      right.shift();
      continue;
    }
    const n = Math.min(size(x), size(y));
    // What both dropped is gone already.
    if (typeof x === "number") push(out, typeof y === "number" ? n : { del: n });
    for (const [side, part] of [
      [left, x],
      [right, y],
    ] as const) {
      if (size(part) === n) side.shift();
      else side[0] = typeof part === "number" ? part - n : { del: size(part) - n };
    }
  }
  return out;
}

/** The text with what both sides did to it. Words that one side took out stay out. */
export const mergeText = (base: string, theirs: string, mine: string): string =>
  applyText(theirs, after(textChange(base, theirs), textChange(base, mine)));

/** Where words were taken out and others written in their place. */
function replaced(change: TextChange): { from: number; to: number; text: string }[] {
  const out: { from: number; to: number; text: string }[] = [];
  let at = 0;
  let now = { from: 0, to: 0, text: "" };
  const close = () => {
    if (now.to > now.from && now.text.trim()) out.push(now);
  };
  for (const part of change) {
    if (typeof part === "number") {
      close();
      at += part;
      now = { from: at, to: at, text: "" };
    } else if (typeof part === "string") now.text += part;
    else {
      at += part.del;
      now.to = at;
    }
  }
  close();
  return out;
}

/** Whether both wrote something else in the place of the same words. */
export function sameWords(base: string, theirs: string, mine: string): boolean {
  const other = replaced(textChange(base, mine));
  return replaced(textChange(base, theirs)).some((x) =>
    other.some((y) => x.from < y.to && y.from < x.to && x.text !== y.text),
  );
}
