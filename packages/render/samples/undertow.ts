import {
  commit,
  createComposition,
  createDocument,
  createEffect,
  createLayer,
  type IdFactory,
  type Layer,
  type MediaAsset,
  type Operation,
  type RuneDocument,
  sequentialIds,
  type TextAnimator,
  type Vec2,
} from "@rune/document";
import { EASINGS, type EasingName } from "@rune/motion";

/**
 * Acceptance film of stage 2 (ADR-0020): an advert for an invented speaker, cut to its own sound.
 * Footage in letters, text animators, shape operators, grading, and a mix of single sounds. The
 * footage and the sounds are made in code (harness/undertow-files.ts); nothing is licensed.
 */

type Step<T> = [t: number, v: T, easing?: EasingName | "hold"];
/** Keys; the easing of a step shapes the movement that starts there. */
const k = <T>(...steps: Step<T>[]) => ({
  v: steps[0]?.[1] as T,
  keys: steps.map(([t, v, easing], i) => {
    const last = steps[i - 1]?.[2];
    const before = last === "hold" ? undefined : last;
    if (easing === "hold") return { t, v, hold: true };
    return {
      t,
      v,
      ...(easing && { out: [...EASINGS[easing].out] as [number, number] }),
      ...(before && { in: [...EASINGS[before].in] as [number, number] }),
    };
  }),
});
const v = <T>(value: T) => ({ v: value });
const p = (x: number, y: number): Vec2 => [x, y];

export const UNDERTOW_FILES = {
  sea: { id: "a_sea0000000", kind: "video", name: "Sea at dusk", duration: 4, fps: 24 },
  ink: { id: "a_ink0000000", kind: "video", name: "Ink in water", duration: 6, fps: 30 },
  bed: { id: "a_bed0000000", kind: "audio", name: "Low bed", duration: 10 },
  kick: { id: "a_kick000000", kind: "audio", name: "Kick", duration: 1 },
  hit: { id: "a_hit0000000", kind: "audio", name: "Impact", duration: 3 },
  rise: { id: "a_rise000000", kind: "audio", name: "Riser", duration: 2 },
  tick: { id: "a_tick000000", kind: "audio", name: "Tick", duration: 0.25 },
} as const;
type File = keyof typeof UNDERTOW_FILES;
export type UndertowFile = File;

const FOAM = "#e9f1f2";
const ABYSS = "#03080b";
const EMBER = "#ff7a4d";

export function undertowFilm(
  ids: IdFactory = sequentialIds("tow"),
  /** The files as they were stored; tests go without. */
  made?: Record<File, { sha256: string; bytes: number; file: string }>,
): {
  doc: RuneDocument;
  id: string;
} {
  const doc = createDocument({ name: "Undertow", ids, now: "2026-01-01T00:00:00.000Z" });
  const comp = createComposition({
    ids,
    name: "Undertow film",
    duration: 10,
    background: ABYSS,
    motionBlur: { enabled: true, shutter: 180, samples: 32 },
  });
  const layers: Layer[] = [];
  const add = <T extends Layer>(layer: T): T => {
    layers.push(layer);
    return layer;
  };
  const fx = ((type, params) => createEffect(type, params, ids)) as typeof createEffect;
  const font = { token: "font.display" };

  // ── sound ──────────────────────────────────────────────────────────────────
  const sound = (file: File, at: number, volume = 1, extra: object = {}) => {
    const { id, name, duration } = UNDERTOW_FILES[file];
    add(
      createLayer(comp, "audio", {
        ids,
        name,
        start: at,
        end: Math.min(comp.duration, at + duration),
        props: { assetId: id, volume: v(volume), ...extra } as never,
      }),
    );
  };
  // The bed ducks under the two impacts and comes back.
  sound("bed", 0, 1, {
    volume: k(
      [0, 0.5, "easy"],
      [1.9, 0.95, "linear"],
      [2, 0.45, "easy"],
      [2.8, 0.8, "linear"],
      [7.45, 0.8, "linear"],
      [7.5, 0.4, "easy"],
      [8.4, 0.75],
    ),
    fadeIn: 0.6,
    fadeOut: 1.4,
  });
  sound("rise", 0, 0.6);
  sound("rise", 5.5, 0.55);
  sound("hit", 2, 0.78);
  sound("hit", 7.5, 0.82, { fadeOut: 0.5 });
  for (const at of [2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7]) sound("kick", at, 0.68);
  for (const [i, at] of [4.25, 4.75, 5.25, 5.75, 6.25, 6.75, 7.25].entries()) {
    sound("tick", at, 0.22 + 0.04 * i);
  }

  // ── 1 · a line that hears ──────────────────────────────────────────────────
  const hum = add(
    createLayer(comp, "shape", {
      ids,
      name: "Line",
      end: 2,
      motionBlur: true,
      props: {
        shape: "path",
        size: v(p(2200, 10)),
        path: v({ closed: false, points: [{ p: p(-1100, 0) }, { p: p(1100, 0) }] }),
        fill: null,
        stroke: v(FOAM),
        strokeWidth: k([0, 2, "easy"], [1.95, 5]),
        trim: {
          start: k([0.1, 0.5, "strong"], [1.1, 0]),
          end: k([0.1, 0.5, "strong"], [1.1, 1]),
          offset: v(0),
        },
        wiggle: {
          size: k([0.3, 0, "in"], [1.95, 120]),
          detail: v(26),
          evolution: k([0, 0], [2, 16]),
          seed: 4,
        },
      } as never,
      transform: { position: v(p(960, 540)) },
      effects: [
        fx("waveWarp", {
          amplitude: k([0.6, 0, "in"], [1.95, 150]),
          wavelength: v(420),
          speed: v(2.2),
        }),
        fx("glow", { threshold: v(0.2), radius: v(90), intensity: v(1.1), tint: v("#5fb6c9") }),
      ],
    }),
  );
  /** Units come in one after another over `length` seconds. */
  const arrive = (
    unit: "letter" | "word",
    at: number,
    length: number,
    from: Partial<TextAnimator>,
    shape: TextAnimator["selector"]["shape"] = "ramp-up",
  ): TextAnimator => ({
    id: ids("x"),
    name: "Arrive",
    selector: {
      unit,
      start: v(0),
      end: v(1),
      offset: k([at, -1, "easy"], [at + length, 1]),
      amount: v(1),
      shape,
    },
    ...from,
  });
  add(
    createLayer(comp, "text", {
      ids,
      name: "You do not hear the sea.",
      start: 0.35,
      end: 2,
      props: {
        text: "You do not hear the sea.",
        font,
        weight: 400,
        size: v(54),
        tracking: k([0.35, 0.05], [2, 0.01]),
        fill: v(FOAM),
        animators: [
          arrive("letter", 0.3, 1.1, { opacity: v(0), blur: v(16), position: v(p(0, 18)) }),
        ],
      },
      transform: { position: v(p(960, 860)) },
    }),
  );

  // ── 2 · the sea, and the sea in a word ─────────────────────────────────────
  add(
    createLayer(comp, "video", {
      ids,
      name: "Sea at dusk",
      start: 2,
      end: 3.5,
      motionBlur: true,
      props: { assetId: UNDERTOW_FILES.sea.id, offset: 0.4 } as never,
      transform: {
        position: v(p(960, 540)),
        scale: k([2, p(1.32, 1.32), "expoOut"], [3.5, p(1.04, 1.04)]),
      },
      effects: [
        // Darker middles, and the sun stays white.
        fx("levels", { gamma: k([2, 1, "expoOut"], [2.5, 0.52]) }),
        fx("adjust", {
          exposure: k([2, 0.9, "expoOut"], [2.5, 0]),
          contrast: v(0.2),
          saturation: v(0.12),
        }),
        fx("sharpen", { amount: v(0.35), radius: v(1.4) }),
      ],
    }),
  );
  const big = (
    text: string,
    start: number,
    end: number,
    size: number,
    extra: Partial<Parameters<typeof createLayer<"text">>[2]> = {},
    props: object = {},
  ) =>
    add(
      createLayer(comp, "text", {
        ids,
        name: text,
        start,
        end,
        motionBlur: true,
        ...extra,
        props: {
          text,
          font,
          weight: 800,
          size: v(size),
          tracking: v(-0.045),
          fill: v(FOAM),
          ...props,
        },
        transform: {
          anchor: v(p(0, -size * 0.36)),
          position: v(p(960, 540)),
          ...extra.transform,
        },
      }),
    );
  big("YOU", 2.5, 3, 460, {
    transform: { scale: k([2.5, p(1.25, 1.25), "expoOut"], [3, p(1, 1)]) },
  });
  big("FEEL", 3, 3.5, 560, {
    transform: { scale: k([3, p(1.25, 1.25), "expoOut"], [3.5, p(1, 1)]) },
  });
  add(
    createLayer(comp, "shape", {
      ids,
      name: "Paper",
      start: 3.5,
      end: 4.5,
      props: { size: v(p(1920, 1080)), fill: v(FOAM) },
      transform: { position: v(p(960, 540)) },
    }),
  );
  const letters = big(
    "IT",
    3.5,
    4.5,
    1080,
    {
      transform: {
        scale: k([3.5, p(1, 1), "linear"], [4, p(1.06, 1.06), "expoIn"], [4.5, p(9, 9)]),
      },
    },
    { tracking: v(-0.02) },
  );
  add(
    createLayer(comp, "video", {
      ids,
      name: "Sea in the word",
      start: 3.5,
      end: 4.5,
      matte: { layerId: letters.id, mode: "alpha" },
      props: { assetId: UNDERTOW_FILES.sea.id, offset: 1.9 } as never,
      transform: { position: v(p(960, 500)), scale: v(p(1.15, 1.15)) },
      effects: [
        fx("levels", { gamma: v(0.45) }),
        fx("adjust", { exposure: v(0), contrast: v(0.2), saturation: v(0.25) }),
      ],
    }),
  );

  // ── 3 · the speaker ────────────────────────────────────────────────────────
  const room = { start: 4.5, end: 7.5 };
  add(
    createLayer(comp, "video", {
      ids,
      name: "Ink in water",
      ...room,
      props: { assetId: UNDERTOW_FILES.ink.id, offset: 0.5, speed: 1.2 } as never,
      transform: {
        position: v(p(960, 540)),
        scale: k([4.5, p(1.5, 1.5), "expoOut"], [7.5, p(1.12, 1.12)]),
      },
      effects: [
        fx("gradientMap", {
          dark: v("#02070a"),
          mid: v("#0c3a47"),
          light: v("#8fd3d6"),
          amount: v(0.9),
        }),
        fx("adjust", { exposure: v(-0.75), contrast: v(0.1) }),
      ],
    }),
  );
  /** A push on every beat that settles before the next. */
  const beat = (rest: number, push: number) =>
    k(
      ...[4.5, 5, 5.5, 6, 6.5, 7].flatMap((t): Step<Vec2>[] => [
        [t, p(rest, rest), "expoOut"],
        [t + 0.07, p(rest * push, rest * push), "easy"],
        [t + 0.4, p(rest, rest), "linear"],
      ]),
    );
  const rig = createLayer(comp, "null", {
    ids,
    name: "Speaker, position",
    ...room,
    transform: {
      position: k([4.5, p(1450, 540), "expoOut"], [7.5, p(1425, 540)]),
      scale: k([4.5, p(1.7, 1.7), "expoOut"], [5.5, p(1.03, 1.03), "linear"], [7.5, p(0.98, 0.98)]),
    },
  });
  const disc = (
    name: string,
    size: number,
    props: object,
    extra: Partial<Parameters<typeof createLayer<"shape">>[2]> = {},
  ) =>
    add(
      createLayer(comp, "shape", {
        ids,
        name,
        ...room,
        parentId: rig.id,
        motionBlur: true,
        ...extra,
        props: { shape: "ellipse", size: v(p(size, size)), ...props } as never,
        transform: { position: v(p(0, 0)), ...extra.transform },
      }),
    );
  const shade = (a: string, b: string, c: string, angle = 115) => ({
    fillGradient: {
      type: "linear",
      angle,
      stops: [
        { color: a, at: 0 },
        { color: b, at: 52 },
        { color: c, at: 100 },
      ],
    },
  });
  // Pressure leaving the speaker: rings that the beat pushes outwards.
  disc(
    "Pressure",
    760,
    {
      fill: null,
      stroke: v("#9fe0e2"),
      strokeWidth: v(2.5),
      repeat: {
        copies: v(7),
        offset: k(
          ...[4.5, 5, 5.5, 6, 6.5, 7].flatMap((t): Step<number>[] => [
            [t, 0, "expoOut"],
            [t + 0.48, 1, "hold"],
          ]),
        ),
        position: v(p(0, 0)),
        scale: v(p(1.14, 1.14)),
        rotation: v(0),
        fade: v(0),
      },
      wiggle: { size: v(16), detail: v(9), evolution: k([4.5, 0], [7.5, 7]), seed: 2 },
    },
    { blend: "screen", transform: { opacity: v(0.6) } },
  );
  disc("Body", 740, shade("#46565c", "#11191c", "#05090b"), {
    effects: [
      fx("bevel", { size: v(16), depth: v(1.1), angle: v(235) }),
      fx("dropShadow", { opacity: v(0.75), distance: v(46), radius: v(90) }),
    ],
  });
  disc(
    "Gasket",
    640,
    { fill: v("#030607") },
    { effects: [fx("innerShadow", { opacity: v(0.9), distance: v(14), radius: v(26) })] },
  );
  // The surround: a rolled rubber edge, moved half as far as the cone.
  disc("Surround", 610, shade("#2b363a", "#0c1214", "#1b2427"), {
    transform: { scale: beat(1, 1.012) },
    effects: [fx("bevel", { size: v(30), depth: v(1.3), angle: v(235) })],
  });
  disc("Cone", 500, shade("#0a1012", "#1a2529", "#37474c"), {
    transform: { scale: beat(1, 1.035) },
    effects: [fx("innerShadow", { opacity: v(0.9), angle: v(60), distance: v(26), radius: v(60) })],
  });
  disc(
    "Cone ribs",
    170,
    {
      fill: null,
      stroke: v("#7f969c"),
      strokeWidth: v(1.6),
      repeat: {
        copies: v(12),
        offset: v(0),
        position: v(p(0, 0)),
        scale: v(p(1.095, 1.095)),
        rotation: v(0),
        fade: v(0.25),
      },
    },
    { transform: { scale: beat(1, 1.035), opacity: v(0.35) } },
  );
  disc("Cap", 176, shade("#ffb08a", EMBER, "#7a2410"), {
    transform: { scale: beat(1, 1.09) },
    effects: [
      fx("bevel", { size: v(26), depth: v(0.7), angle: v(235) }),
      fx("glow", {
        threshold: v(0.35),
        radius: v(120),
        intensity: k(
          ...[4.5, 5, 5.5, 6, 6.5, 7].flatMap((t): Step<number>[] => [
            [t, 0.35, "expoOut"],
            [t + 0.07, 1.7, "easy"],
            [t + 0.42, 0.35, "linear"],
          ]),
        ),
        tint: v(EMBER),
      }),
    ],
  });
  add(rig as Layer);

  const leave = (y: number): ReturnType<typeof k<Vec2>> =>
    k([4.6, p(150, y), "linear"], [7.1, p(150, y), "expoIn"], [7.48, p(-1300, y)]);
  const line = (
    text: string,
    at: number,
    y: number,
    size: number,
    weight: number,
    color: string,
    unit: "letter" | "word",
  ) =>
    add(
      createLayer(comp, "text", {
        ids,
        name: text,
        start: at,
        end: room.end,
        motionBlur: true,
        props: {
          text,
          font,
          weight,
          size: v(size),
          align: "left",
          tracking: v(size > 100 ? -0.05 : -0.01),
          fill: v(color),
          animators: [
            arrive(unit, at, 0.9, {
              position: v(p(0, size * 0.9)),
              opacity: v(0),
              blur: v(size * 0.12),
              rotation: v(unit === "letter" ? 9 : 0),
            }),
          ],
        },
        transform: { position: leave(y) },
      }),
    );
  line("Undertow", 4.7, 520, 176, 700, FOAM, "letter");
  line("A speaker you feel before you hear.", 5.1, 604, 42, 400, "#a9c6c9", "word");
  for (const [i, text] of ["18 Hz", "310 mm", "9.4 kg"].entries()) {
    const at = 5.5 + i * 0.25;
    add(
      createLayer(comp, "text", {
        ids,
        name: text,
        start: at,
        end: room.end,
        motionBlur: true,
        props: {
          text,
          font,
          weight: 500,
          size: v(34),
          align: "left",
          tracking: v(-0.01),
          fill: k([at, EMBER, "easy"], [at + 0.5, FOAM]),
        },
        transform: {
          position: k(
            [at, p(150 + i * 200, 730), "linear"],
            [7.1, p(150 + i * 200, 730), "expoIn"],
            [7.48, p(-1300 + i * 200, 730)],
          ),
          opacity: k([at, 0, "out"], [at + 0.12, 1]),
        },
      }),
    );
  }

  // ── 4 · end card ───────────────────────────────────────────────────────────
  add(
    createLayer(comp, "video", {
      ids,
      name: "Ink, ember",
      start: 7.5,
      props: { assetId: UNDERTOW_FILES.ink.id, offset: 3 } as never,
      transform: {
        position: v(p(960, 540)),
        scale: k([7.5, p(1.7, 1.7), "expoOut"], [10, p(1.25, 1.25)]),
      },
      effects: [
        fx("gradientMap", {
          dark: v("#120503"),
          mid: v("#a8371b"),
          light: v("#ffc79a"),
          amount: v(1),
        }),
        fx("adjust", { exposure: k([7.5, 1.4, "expoOut"], [8.6, -0.55]), contrast: v(0.12) }),
      ],
    }),
  );
  add(
    createLayer(comp, "text", {
      ids,
      name: "Wordmark",
      start: 7.5,
      motionBlur: true,
      props: {
        text: "UNDERTOW",
        font,
        weight: 800,
        size: v(250),
        tracking: k([7.5, 0.12, "expoOut"], [10, -0.035]),
        fill: v("#fff4ea"),
        animators: [
          arrive("letter", 7.45, 0.8, { blur: v(40), opacity: v(0), scale: v(p(1.7, 1.7)) }),
        ],
      },
      transform: { position: v(p(960, 610)) },
      effects: [
        fx("dropShadow", { color: v("#2a0a04"), opacity: v(0.55), distance: v(10), radius: v(60) }),
      ],
    }),
  );
  add(
    createLayer(comp, "text", {
      ids,
      name: "Tagline",
      start: 8.2,
      props: {
        text: "Stand closer.",
        font,
        weight: 500,
        size: v(46),
        tracking: v(-0.01),
        fill: v("#fff4ea"),
        animators: [
          arrive("word", 8.2, 0.9, { opacity: v(0), position: v(p(0, 26)), blur: v(10) }),
        ],
      },
      transform: { position: v(p(960, 712)) },
    }),
  );

  // ── finish ─────────────────────────────────────────────────────────────────
  add(
    createLayer(comp, "adjustment", {
      ids,
      name: "Finish",
      effects: [
        fx("chromaticAberration", {
          amount: k(
            [1.7, 0, "in"],
            [2, 26, "expoOut"],
            [2.6, 1.5, "linear"],
            [4.3, 1.5, "in"],
            [4.5, 20, "expoOut"],
            [5, 1.5, "linear"],
            [7.3, 1.5, "in"],
            [7.5, 30, "expoOut"],
            [8.2, 1.5],
          ),
        }),
        fx("colorWheels", { liftAmount: v(0.16), gammaAmount: v(0), gainAmount: v(0.12) }),
        fx("vignette", {
          // The paper scene stays clean.
          amount: k([3.4, 0.34, "hold"], [3.5, 0, "hold"], [4.5, 0.34]),
          radius: v(0.85),
          softness: v(0.8),
        }),
        fx("grain", { amount: v(0.06), size: v(1.4) }),
      ],
    }),
  );

  const files: Operation[] = (
    Object.entries(UNDERTOW_FILES) as [File, (typeof UNDERTOW_FILES)[File]][]
  ).map(([key, file], i) => {
    const { sha256, bytes } = made?.[key] ?? {
      sha256: (i + 1).toString(16).repeat(64).slice(0, 64),
      bytes: 1,
    };
    const { id, kind, name, duration } = file;
    const shared = { key: `local/${sha256}`, sha256, bytes, duration };
    const asset = {
      id,
      kind,
      name,
      origin: "generated",
      ...(made && { from: { library: "rune-samples", id: made[key].file } }),
      storage:
        kind === "video"
          ? {
              ...shared,
              mime: "video/mp4",
              width: 1920,
              height: 1080,
              fps: file.fps,
              hasAudio: false,
            }
          : { ...shared, mime: made ? "audio/ogg" : "audio/wav" },
    };
    return { type: "asset.add", params: { asset: asset as MediaAsset } } as Operation;
  });
  const ops: Operation[] = [
    ...files,
    { type: "composition.add", params: { composition: comp } },
    { type: "layer.add", params: { compositionId: comp.id, layers } },
  ];
  const result = commit(doc, ops, { actor: "user", ids });
  if (!result.ok) throw new Error(`${result.error.message} (${result.error.path ?? ""})`);
  if (!result.doc.compositions?.[comp.id]?.layers[hum.id])
    throw new Error("The film is incomplete");
  return { doc: result.doc, id: comp.id };
}
