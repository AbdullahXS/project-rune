/** Numbers typed while a handle is being dragged: "240", "+20", "50%", "*2", "240x120". */

/** The keys that go into the number instead of doing something else. */
export const TYPED_KEY = /^[\d.,+\-*/%x×]$/;

/** One amount. A leading `+` adds to `from`, `*` and `/` work on it, `%` is a share of it. */
export function typedNumber(text: string, from: number): number | null {
  const m = /^([+*/]?)(-?\d*\.?\d+)(%?)$/.exec(text.trim().replace(",", "."));
  if (!m) return null;
  let n = Number(m[2]);
  if (!Number.isFinite(n)) return null;
  if (m[3]) n = (from * n) / 100;
  if (m[1] === "+") return from + n;
  if (m[1] === "*") return from * n;
  if (m[1] === "/") return n === 0 ? null : from / n;
  return n;
}

/** Two amounts split by `x`; a missing or unfinished one is null. */
export function typedPair(
  text: string,
  from: readonly [number, number],
): [number | null, number | null] {
  const [a = "", b = ""] = text.split(/[x×]/);
  return [typedNumber(a, from[0]), typedNumber(b, from[1])];
}
