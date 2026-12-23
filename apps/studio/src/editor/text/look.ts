/** How a range of a text looks: the format all of it shares, or "mixed" where it differs. */
import {
  TEXT_FORMAT_KEYS,
  type TextFormat,
  type TextFormatKey,
  type TextRun,
  textSegments,
} from "@rune/document";

export type RangeLook = { [K in TextFormatKey]?: TextFormat[K] | "mixed" };

export function rangeLook(
  text: string,
  runs: readonly TextRun[] | undefined,
  from: number,
  to: number,
): RangeLook {
  const formats: TextFormat[] = [];
  let at = 0;
  let before: TextFormat = {};
  for (const s of textSegments(text, runs)) {
    const end = at + s.text.length;
    if (at < to && end > from) formats.push(s.format ?? {});
    // A caret takes the look of the letter before it.
    if (from === to && at < from && end >= from) before = s.format ?? {};
    at = end;
  }
  if (from === to) return before;
  const look: Record<string, unknown> = {};
  for (const key of TEXT_FORMAT_KEYS) {
    const values = formats.map((f) => f[key]);
    const same = values.every((v) => JSON.stringify(v) === JSON.stringify(values[0]));
    if (!same) look[key] = "mixed";
    else if (values[0] !== undefined) look[key] = values[0];
  }
  return look as RangeLook;
}

/** The link around an offset, so that a caret inside it can edit all of it. */
export function linkAround(
  runs: readonly TextRun[] | undefined,
  at: number,
): { start: number; end: number; href: string } | null {
  let found: { start: number; end: number; href: string } | null = null;
  for (const r of runs ?? []) {
    if (!r.href) continue;
    if (found && found.end === r.start && found.href === r.href) found.end = r.end;
    else if (found && found.start <= at && found.end >= at) return found;
    else found = { start: r.start, end: r.end, href: r.href };
  }
  return found && found.start <= at && found.end >= at ? found : null;
}
