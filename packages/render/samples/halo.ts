import {
  commit,
  createComposition,
  createDocument,
  createEffect,
  createLayer,
  type IdFactory,
  type Layer,
  type Operation,
  type RuneDocument,
  sequentialIds,
  type Vec2,
} from "@rune/document";
import { EASINGS, type EasingName } from "@rune/motion";

/**
 * Acceptance film of stage 1 (ADR-0020): an advert for an invented lamp, built only with the
 * operations a person uses in Studio, so everything in it stays editable.
 */

type Step<T> = [t: number, v: T, easing?: EasingName];
/** Keys; the easing of a step shapes the movement that starts there. */
const k = <T>(...steps: Step<T>[]) => ({
  v: steps[0]?.[1] as T,
  keys: steps.map(([t, v, easing], i) => {
    const before = steps[i - 1]?.[2];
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

const AMBER = "#ffb45c";
const CREAM = "#fff0d8";
const INK = "#0a0605";

export function haloFilm(ids: IdFactory = sequentialIds("halo")): {
  doc: RuneDocument;
  id: string;
} {
  let doc = createDocument({ name: "Halo", ids, now: "2026-01-01T00:00:00.000Z" });
  const comp = createComposition({
    ids,
    name: "Halo film",
    duration: 9,
    background: "#050303",
    motionBlur: { enabled: true, shutter: 200, samples: 48 },
  });
  const layers: Layer[] = [];
  const add = <T extends Layer>(layer: T): T => {
    layers.push(layer);
    return layer;
  };
  const fx = ((type, params) => createEffect(type, params, ids)) as typeof createEffect;
  const font = { token: "font.display" };
  const full = v(p(1920, 1080));

  // ── 1 · a line of light draws a ring ───────────────────────────────────────
  const drift = createLayer(comp, "null", {
    ids,
    name: "Camera, opening",
    transform: {
      scale: k([0, p(0.86, 0.86), "easy"], [1.75, p(1, 1), "expoIn"], [2.35, p(7, 7)]),
      rotation: k([0, -24, "easy"], [1.75, 0, "expoIn"], [2.35, 30]),
    },
  });
  add(
    createLayer(comp, "shape", {
      ids,
      name: "Warm air",
      end: 2.4,
      props: {
        shape: "ellipse",
        size: v(p(2600, 1900)),
        fillGradient: {
          type: "radial",
          stops: [
            { color: "#8a4a1c", at: 0 },
            { color: "#8a4a1c55", at: 30 },
            // The gradient ends at the corners of the box, so the oval itself ends at 70.
            { color: "#8a4a1c00", at: 68 },
          ],
        },
      },
      transform: { opacity: k([0.5, 0, "easy"], [1.6, 0.55, "easy"], [1.9, 0.9]) },
    }),
  );
  const ring = add(
    createLayer(comp, "shape", {
      ids,
      name: "Ring of light",
      end: 2.35,
      parentId: drift.id,
      motionBlur: true,
      props: {
        shape: "ellipse",
        size: v(p(500, 500)),
        fill: null,
        stroke: v(CREAM),
        strokeWidth: k([0.2, 3, "easy"], [1.45, 12]),
        strokeCap: "round",
        trim: { start: v(0), end: k([0.2, 0, "strong"], [1.5, 1]), offset: v(-0.25) },
      },
      transform: { position: v(p(0, 0)) },
      effects: [
        fx("glow", {
          threshold: v(0.2),
          radius: v(150),
          intensity: k([0.2, 0.9, "easy"], [1.4, 1.2, "out"], [1.55, 3.4, "out"], [1.95, 1.5]),
          tint: v(AMBER),
        }),
      ],
    }),
  );
  add(drift as Layer);

  // ── 2 · kinetic type on colour ─────────────────────────────────────────────
  const field = (name: string, color: string, at: number, end: number, from: Vec2) =>
    add(
      createLayer(comp, "shape", {
        ids,
        name,
        start: at,
        end,
        motionBlur: true,
        props: { size: full, fill: v(color) },
        transform: { position: k([at, from, "expoOut"], [at + 0.42, p(960, 540)]) },
      }),
    );
  const word = (
    text: string,
    color: string,
    at: number,
    end: number,
    from: Vec2,
    size: number,
    y = 540,
  ) =>
    add(
      createLayer(comp, "text", {
        ids,
        name: text,
        start: at,
        end,
        motionBlur: true,
        props: {
          text,
          font,
          weight: 800,
          size: v(size),
          tracking: k([at, 0.02, "expoOut"], [end, -0.045]),
          fill: v(color),
        },
        transform: {
          anchor: v(p(0, -size * 0.36)),
          position: k(
            [at, p(960 + from[0], y + from[1]), "expoOut"],
            [at + 0.45, p(960, y), "linear"],
            [end, p(960 - from[0] * 0.02, y - from[1] * 0.02)],
          ),
          scale: k([at, p(1.12, 1.12), "expoOut"], [end, p(1, 1)]),
        },
      }),
    );
  field("Amber field", AMBER, 2.2, 3.05, p(960, 1620));
  word("LIGHT", INK, 2.24, 3.05, p(0, 900), 560);
  field("Dark field", INK, 2.9, 3.75, p(2880, 540));
  word("HAS A", AMBER, 2.94, 3.75, p(1700, 0), 520);
  field("Cream field", CREAM, 3.6, 4.55, p(960, -540));
  word("SHAPE", INK, 3.64, 4.55, p(0, -900), 540);

  // ── 3 · the lamp in its room ───────────────────────────────────────────────
  const room = { start: 4.4, end: 7.35 };
  const appear = (at: number, to = 1) => k([at, 0, "easy"], [at + 0.6, to]);
  add(
    createLayer(comp, "shape", {
      ids,
      name: "Wall",
      ...room,
      props: {
        size: v(p(3400, 1700)),
        fillGradient: {
          type: "radial",
          stops: [
            { color: "#6b3a1d", at: 0 },
            { color: "#2c1510", at: 45 },
            { color: "#0b0606", at: 100 },
          ],
        },
      },
      transform: { position: v(p(1330, 430)), opacity: k([4.4, 0, "out"], [4.7, 1]) },
    }),
  );
  const lampRig = createLayer(comp, "null", {
    ids,
    name: "Camera, room",
    ...room,
    transform: {
      position: k([4.4, p(1380, 440), "expoOut"], [7.35, p(1330, 440)]),
      scale: k([4.4, p(1.35, 1.35), "expoOut"], [5.6, p(1.04, 1.04), "linear"], [7.35, p(1, 1)]),
    },
  });
  const lamp = (name: string, extra: Partial<Parameters<typeof createLayer<"shape">>[2]> = {}) =>
    createLayer(comp, "shape", {
      ids,
      name,
      ...room,
      parentId: lampRig.id,
      motionBlur: true,
      props: {
        shape: "ellipse",
        size: v(p(560, 560)),
        fill: null,
        stroke: v("#fff6e6"),
        strokeWidth: v(26),
      },
      transform: { position: v(p(0, 0)) },
      ...extra,
    });
  add(
    lamp("Light on the wall", {
      motionBlur: false,
      props: {
        shape: "ellipse",
        size: v(p(620, 620)),
        fill: null,
        stroke: v("#ff9a3d"),
        strokeWidth: v(110),
      },
      effects: [fx("blur", { radius: v(90) })],
      blend: "screen",
      transform: { position: v(p(0, 0)), opacity: appear(4.5, 0.75) },
    }),
  );
  add(
    createLayer(comp, "shape", {
      ids,
      name: "Floor",
      ...room,
      props: {
        size: v(p(2600, 300)),
        fillGradient: {
          type: "linear",
          angle: 180,
          stops: [
            { color: "#1d0f0b", at: 0 },
            { color: "#060303", at: 100 },
          ],
        },
      },
      transform: { position: v(p(960, 1030)) },
    }),
  );
  add(
    lamp("Reflection", {
      motionBlur: false,
      blend: "screen",
      props: {
        shape: "ellipse",
        size: v(p(600, 90)),
        fill: null,
        stroke: v("#ffb066"),
        strokeWidth: v(34),
      },
      transform: { position: v(p(0, 560)), opacity: appear(4.6, 0.55) },
      effects: [
        fx("directionalBlur", { length: v(150), angle: v(90) }),
        fx("blur", { radius: v(34) }),
      ],
    }),
  );
  add(
    createLayer(comp, "shape", {
      ids,
      name: "Cord",
      ...room,
      parentId: lampRig.id,
      props: { size: v(p(3, 500)), fill: v("#1a0f0b") },
      transform: { position: v(p(0, -540)) },
    }),
  );
  add(
    lamp("Lamp body", {
      props: {
        shape: "ellipse",
        size: v(p(600, 600)),
        fill: null,
        stroke: v("#3a2a22"),
        strokeWidth: v(22),
      },
      effects: [fx("bevel", { size: v(12), depth: v(1.4), angle: v(250) })],
    }),
  );
  add(
    lamp("Lamp light", {
      effects: [
        fx("glow", {
          threshold: v(0.3),
          radius: v(170),
          intensity: k([4.5, 0, "easy"], [4.95, 2.2, "easy"], [5.5, 1.35]),
          tint: v("#ffb45c"),
        }),
      ],
    }),
  );
  add(lampRig as Layer);

  const line = (
    text: string,
    at: number,
    y: number,
    size: number,
    weight: number,
    color: string,
    tracking = -0.03,
  ) => {
    // The line rises out of its own baseline: a mask that stays while the words move behind it.
    const stage = add(
      createLayer(comp, "shape", {
        ids,
        name: `${text}, window`,
        start: at,
        end: room.end,
        props: { size: v(p(1000, size * 1.25)), fill: v("#ffffff") },
        transform: { position: v(p(150 + 500, y - size * 0.3)) },
      }),
    );
    add(
      createLayer(comp, "text", {
        ids,
        name: text,
        start: at,
        end: room.end,
        motionBlur: true,
        matte: { layerId: stage.id, mode: "alpha" },
        props: {
          text,
          font,
          weight,
          size: v(size),
          align: "left",
          tracking: v(tracking),
          fill: v(color),
        },
        transform: {
          position: k(
            [at, p(150, y + size * 1.3), "expoOut"],
            [at + 0.9, p(150, y), "linear"],
            [6.95, p(150, y), "expoIn"],
            [7.3, p(150, y - size * 1.4)],
          ),
        },
      }),
    );
  };
  line("Halo One", 4.95, 500, 190, 700, CREAM, -0.045);
  line("A ring of light, and nothing else.", 5.15, 590, 46, 400, "#d9b48f", -0.01);
  for (const [i, text] of ["2700 K", "1200 lm", "Dims to 1 %"].entries()) {
    const at = 5.45 + i * 0.1;
    const x = 150 + i * 250;
    add(
      createLayer(comp, "shape", {
        ids,
        name: `${text}, rule`,
        start: at,
        end: room.end,
        props: { size: v(p(210, 2)), fill: v(AMBER) },
        transform: {
          anchor: v(p(-105, 0)),
          position: v(p(x, 720)),
          scale: k(
            [at, p(0, 1), "expoOut"],
            [at + 0.8, p(1, 1), "linear"],
            [6.95, p(1, 1), "expoIn"],
            [7.25, p(0, 1)],
          ),
        },
      }),
    );
    add(
      createLayer(comp, "text", {
        ids,
        name: text,
        start: at,
        end: room.end,
        props: {
          text,
          font,
          weight: 500,
          size: v(32),
          align: "left",
          tracking: v(-0.01),
          fill: v(CREAM),
        },
        transform: {
          position: v(p(x, 772)),
          opacity: k([at + 0.2, 0, "easy"], [at + 0.7, 1, "linear"], [6.95, 1, "easy"], [7.2, 0]),
        },
      }),
    );
  }

  // ── 4 · end card ───────────────────────────────────────────────────────────
  add(
    createLayer(comp, "shape", {
      ids,
      name: "Night",
      start: 7.1,
      props: { size: full, fill: v("#050303") },
      transform: { opacity: k([7.1, 0, "easy"], [7.45, 1]) },
    }),
  );
  add(
    createLayer(comp, "text", {
      ids,
      name: "Wordmark",
      start: 7.3,
      props: {
        text: "HALO",
        font,
        weight: 700,
        size: v(300),
        tracking: k([7.3, 0.32, "expoOut"], [9, 0.06]),
        fill: v("#e9c79c"),
      },
      transform: {
        position: v(p(960, 610)),
        opacity: k([7.3, 0, "easy"], [7.75, 1]),
      },
      effects: [
        fx("blur", { radius: k([7.3, 40, "expoOut"], [8, 0]) }),
        fx("lightSweep", {
          position: k([7.7, -0.3, "easy"], [8.7, 1.3]),
          width: v(260),
          intensity: v(0.55),
          color: v("#fff3df"),
        }),
        fx("glow", {
          threshold: v(0.6),
          radius: v(140),
          intensity: v(0.55),
          tint: v(AMBER),
        }),
      ],
    }),
  );
  add(
    createLayer(comp, "text", {
      ids,
      name: "Tagline",
      start: 7.9,
      props: {
        text: "Light, shaped.",
        font,
        weight: 400,
        size: v(44),
        tracking: v(0),
        fill: v("#d9b48f"),
      },
      transform: {
        position: k([7.9, p(960, 724), "expoOut"], [8.7, p(960, 704)]),
        opacity: k([7.9, 0, "easy"], [8.4, 1]),
      },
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
            [1.8, 0, "in"],
            [2.25, 22, "expoOut"],
            [2.8, 0, "linear"],
            [4.35, 0, "in"],
            [4.5, 14, "expoOut"],
            [5.1, 0],
          ),
        }),
        fx("vignette", { amount: v(0.35), radius: v(0.85), softness: v(0.8) }),
        fx("grain", { amount: v(0.07), size: v(1.4) }),
      ],
    }),
  );

  const ops: Operation[] = [
    { type: "composition.add", params: { composition: comp } },
    { type: "layer.add", params: { compositionId: comp.id, layers } },
  ];
  const result = commit(doc, ops, { actor: "user", ids });
  if (!result.ok) throw new Error(`${result.error.message} (${result.error.path ?? ""})`);
  doc = result.doc;
  if (!doc.compositions?.[comp.id]?.layers[ring.id]) throw new Error("The film is incomplete");
  return { doc, id: comp.id };
}
