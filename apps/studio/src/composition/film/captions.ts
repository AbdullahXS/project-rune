import {
  type CaptionCue,
  type CaptionsProps,
  type Composition,
  createLayer,
  type Layer,
  type LayerOf,
  type Operation,
} from "@rune/document";
import { SAME_TIME, snapToFrame } from "@rune/motion";
import { setOp } from "../edits.ts";

/**
 * Editing subtitles. Cue times count from the start of their layer, or `offset` before it; the
 * functions here take times of the composition. A cue never passes or overlaps its neighbours by dragging, so its
 * number stays the same.
 */

export type CaptionLayer = LayerOf<"captions">;
/** Composition time at which the subtitles' own time is 0. */
export const zero = (layer: CaptionLayer) => layer.start - layer.props.offset;
const clean = (t: number) => Math.round(t * 1e6) / 1e6;

/** A subtitle layer over the whole composition, sized for its frame. Also for speech recognition. */
export function captionLayer(
  comp: Pick<Composition, "width" | "height" | "duration">,
  cues: readonly CaptionCue[] = [],
): CaptionLayer {
  // Of the shorter side, so that they can be read in a tall film too.
  const size = Math.max(8, Math.round(Math.min(comp.width, comp.height) * 0.05));
  return createLayer(comp, "captions", {
    // Subtitles that end after the film are kept, in case it gets longer.
    end: Math.max(comp.duration, 0.01),
    transform: { position: { v: [comp.width / 2, Math.round(comp.height * 0.91)] } },
    props: {
      cues: cues.map(({ start, end, text }) => ({ start, end, text })),
      size,
      width: Math.round(comp.width * 0.84),
      outline: { color: "#000000", width: Math.max(1, Math.round(size / 10)) },
    },
  });
}

export const putCues = (
  comp: Composition,
  layer: Layer,
  cues: readonly CaptionCue[],
): Operation[] => [setOp(comp, layer.id, "props.cues", cues)];

const replaced = (cues: readonly CaptionCue[], i: number, ...by: CaptionCue[]) => [
  ...cues.slice(0, i),
  ...by,
  ...cues.slice(i + 1),
];

/** Free time around cue `i`, in layer seconds. */
const between = (cues: readonly CaptionCue[], i: number) => ({
  lo: i > 0 ? Math.min((cues[i - 1] as CaptionCue).end, (cues[i] as CaptionCue).start) : 0,
  hi: Math.max(cues[i + 1]?.start ?? 360000, (cues[i] as CaptionCue).end),
});

/** An empty subtitle at `t`, two seconds long or up to the next; null when one is there already. */
export function addCue(
  comp: Composition,
  layer: CaptionLayer,
  t: number,
): { cues: CaptionCue[]; index: number } | null {
  const { cues } = layer.props;
  const start = clean(Math.max(0, snapToFrame(t, comp.fps) - zero(layer)));
  if (cues.some((c) => c.start <= start + SAME_TIME && c.end > start + SAME_TIME)) return null;
  const index = cues.filter((c) => c.start <= start).length;
  const end = Math.min(start + 2, cues[index]?.start ?? 360000);
  if (end - start < 0.5 / comp.fps) return null;
  return {
    cues: [...cues.slice(0, index), { start, end: clean(end), text: "" }, ...cues.slice(index)],
    index,
  };
}

export function moveCue(
  comp: Composition,
  layer: CaptionLayer,
  i: number,
  by: number,
): CaptionCue[] {
  const { cues } = layer.props;
  const cue = cues[i];
  if (!cue) return cues;
  const { lo, hi } = between(cues, i);
  const length = cue.end - cue.start;
  const step = snapToFrame(by, comp.fps);
  const start = clean(Math.min(hi - length, Math.max(lo, cue.start + step)));
  return replaced(cues, i, { ...cue, start, end: clean(start + length) });
}

/** One edge to composition time `t`. */
export function trimCue(
  comp: Composition,
  layer: CaptionLayer,
  i: number,
  edge: "start" | "end",
  t: number,
): CaptionCue[] {
  const { cues } = layer.props;
  const cue = cues[i];
  if (!cue) return cues;
  const { lo, hi } = between(cues, i);
  const at = snapToFrame(t, comp.fps) - zero(layer);
  const frame = 1 / comp.fps;
  const next =
    edge === "start"
      ? { ...cue, start: clean(Math.max(lo, Math.min(at, cue.end - frame))) }
      : { ...cue, end: clean(Math.min(hi, Math.max(at, cue.start + frame))) };
  return replaced(cues, i, next);
}

export const writeCue = (layer: CaptionLayer, i: number, text: string) => {
  const cue = layer.props.cues[i];
  return cue ? replaced(layer.props.cues, i, { ...cue, text: text.slice(0, 2000) }) : [];
};

export const removeCue = (layer: CaptionLayer, i: number) => replaced(layer.props.cues, i);

/** In two at composition time `t`, the words shared out by time; null outside the subtitle. */
export function splitCue(
  comp: Composition,
  layer: CaptionLayer,
  i: number,
  t: number,
): CaptionCue[] | null {
  const cue = layer.props.cues[i];
  const at = clean(snapToFrame(t, comp.fps) - zero(layer));
  if (!cue || at <= cue.start + SAME_TIME || at >= cue.end - SAME_TIME) return null;
  const share = ((at - cue.start) / (cue.end - cue.start)) * cue.text.length;
  const gaps = [...cue.text.matchAll(/\s+/g)].map((m) => m.index);
  const gap = gaps.length
    ? gaps.reduce((a, b) => (Math.abs(b - share) < Math.abs(a - share) ? b : a))
    : cue.text.length;
  return replaced(
    layer.props.cues,
    i,
    { start: cue.start, end: at, text: cue.text.slice(0, gap).trim() },
    { start: at, end: cue.end, text: cue.text.slice(gap).trim() },
  );
}

/** Cue `i` and the one after it as one. */
export function joinCue(layer: CaptionLayer, i: number): CaptionCue[] | null {
  const { cues } = layer.props;
  const [a, b] = [cues[i], cues[i + 1]];
  if (!a || !b) return null;
  const text = [a.text, b.text].filter(Boolean).join(" ").slice(0, 2000);
  return [
    ...cues.slice(0, i),
    { start: a.start, end: Math.max(a.end, b.end), text },
    ...cues.slice(i + 2),
  ];
}

/** Characters a second: above about 20 nobody can follow. */
export const readingSpeed = ({ start, end, text }: CaptionCue) =>
  [...text.replace(/\s+/g, " ")].length / Math.max(0.01, end - start);
export const TOO_FAST = 20;

/** What the layer shows, as a file would hold it: composition time, cut to the layer's own time. */
export const cuesForFile = (comp: Composition, layer: CaptionLayer): CaptionCue[] =>
  layer.props.cues.flatMap((c) => {
    const start = Math.max(0, layer.start, c.start + zero(layer));
    const end = Math.min(comp.duration, layer.end, c.end + zero(layer));
    return end - start > SAME_TIME ? [{ start: clean(start), end: clean(end), text: c.text }] : [];
  });

/**
 * Subtitles follow an edit of the pictures below them: `gone` stretches of time are closed, or from
 * `at` on everything moves by `by`. Subtitles wholly inside a closed stretch go with it.
 */
export function rippleCues(
  comp: Composition,
  not: readonly string[],
  edit: { gone: readonly { start: number; end: number }[] } | { at: number; by: number },
): Operation[] {
  return mapCues(comp, not, (t) => {
    if ("at" in edit) return t >= edit.at - SAME_TIME ? t + edit.by : t;
    return t - edit.gone.reduce((sum, g) => sum + Math.max(0, Math.min(t, g.end) - g.start), 0);
  });
}

/** Gives every subtitle the place that `to` names for its moments; one with no time left goes. */
export function mapCues(
  comp: Composition,
  not: readonly string[],
  /** `end` when it asks for where words end, which may go another way than what follows them. */
  to: (t: number, end: boolean) => number,
): Operation[] {
  return Object.values(comp.layers).flatMap((layer) => {
    if (layer.type !== "captions" || layer.locked || not.includes(layer.id)) return [];
    const base = zero(layer);
    // A layer that begins after the edit has moved as a whole.
    const moved = base + to(layer.start, false) - layer.start;
    const cues = layer.props.cues.flatMap((c) => {
      const [a, b] = [to(c.start + base, false), to(c.end + base, true)];
      // One spoken over the edit keeps its beginning and gives way at its end. What runs backwards
      // ends where it began.
      const start = clean(Math.max(0, Math.min(a, b) - moved));
      const end = clean(Math.max(a, b) - moved);
      return end - start > SAME_TIME ? [{ ...c, start, end }] : [];
    });
    cues.sort((a, b) => a.start - b.start);
    const same =
      cues.length === layer.props.cues.length &&
      cues.every((c, i) => {
        const old = layer.props.cues[i] as CaptionCue;
        // Turned round, others may lie where these were.
        return (
          c.text === old.text &&
          Math.abs(c.start - old.start) < SAME_TIME &&
          Math.abs(c.end - old.end) < SAME_TIME
        );
      });
    return same ? [] : putCues(comp, layer, cues);
  });
}

/** Looks to start from; every value stays editable. */
export const CAPTION_LOOKS: Record<
  string,
  {
    label: string;
    props(size: number): Pick<CaptionsProps, "fill" | "outline" | "plate" | "weight">;
  }
> = {
  outline: {
    label: "Outline",
    props: (size) => ({
      fill: "#ffffff",
      weight: 600,
      outline: { color: "#000000", width: Math.max(1, Math.round(size / 10)) },
      plate: undefined,
    }),
  },
  plate: {
    label: "Plate",
    props: (size) => ({
      fill: "#ffffff",
      weight: 500,
      outline: undefined,
      plate: {
        color: "#000000b3",
        padding: Math.round(size * 0.18),
        radius: Math.round(size * 0.12),
      },
    }),
  },
  yellow: {
    label: "Yellow",
    props: (size) => ({
      fill: "#ffe14d",
      weight: 700,
      outline: { color: "#000000", width: Math.max(1, Math.round(size / 9)) },
      plate: undefined,
    }),
  },
  plain: {
    label: "Plain",
    props: () => ({ fill: "#ffffff", weight: 600, outline: undefined, plate: undefined }),
  },
};

export const lookOps = (comp: Composition, layer: CaptionLayer, look: string): Operation[] => {
  const made = CAPTION_LOOKS[look]?.props(layer.props.size);
  return made
    ? (["fill", "weight", "outline", "plate"] as const).map((key) =>
        setOp(comp, layer.id, `props.${key}`, made[key]),
      )
    : [];
};
