import {
  type BezierPath,
  commit,
  createComposition,
  createDocument,
  createEffect,
  createFluidSource,
  createLayer,
  createMaterial,
  createScene,
  createSceneObject,
  type IdFactory,
  type Layer,
  type RuneDocument,
  type SceneObject,
  sequentialIds,
  type Vec2,
  type Vec3,
} from "@rune/document";
import { EASINGS, type EasingName } from "@rune/motion";

/**
 * Acceptance film of stage 4 (ADR-0020): an advert for an invented whisky. A word burns with a real
 * flow of fire, falls to dust from its own outline, and the name stands solid in beams of light.
 * Everything is an ordinary layer: the burning word is still text.
 */

type Step<T> = [t: number, v: T, easing?: EasingName];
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
const s3 = (x: number, y: number, z: number): Vec3 => [x, y, z];

const CREAM = "#f3e3cd";
const FLAME = ["#140c0a", "#4a0b02", "#c42c03", "#ff7c10", "#ffc84a", "#fff3cc"];
const PLACES = [0, 0.18, 0.4, 0.65, 0.88, 1];

const block = (x: number, y: number, w: number, h: number): BezierPath => ({
  closed: true,
  points: [{ p: [x, y] }, { p: [x + w, y] }, { p: [x + w, y + h] }, { p: [x, y + h] }],
});

export function cinderFilm(ids: IdFactory = sequentialIds("cinder")): {
  doc: RuneDocument;
  id: string;
} {
  const base = createDocument({ name: "Cinder", ids, now: "2026-01-01T00:00:00.000Z" });
  const comp = createComposition({ ids, name: "Cinder film", duration: 9, background: "#050304" });
  comp.motionBlur = { ...comp.motionBlur, enabled: true };
  const fx = ((type, params) => createEffect(type, params, ids)) as typeof createEffect;

  // ── the burning word ───────────────────────────────────────────────────────
  const GONE = 2.7;
  const SWEEP = 1.7;
  const word = createLayer(comp, "text", {
    ids,
    name: "Fire",
    end: GONE + SWEEP + 0.4,
    transform: {
      position: v(p(960, 690)),
      scale: k([0, p(0.96, 0.96), "linear"], [GONE, p(1, 1)]),
    },
    props: {
      text: "FIRE",
      font: { token: "font.display" },
      weight: 800,
      size: v(460),
      tracking: v(0.01),
      align: "center",
      fill: k([0, "#0d0504"], [0.9, "#5a1a06"], [2.2, "#7a2408"], [GONE + 1, "#3a2018"]),
    },
    masks: [
      {
        id: ids("m"),
        name: "Still standing",
        mode: "add",
        path: k(
          [GONE, block(-640, -900, 3000, 1800)],
          [GONE + SWEEP, block(660, -900, 3000, 1800)],
        ),
        feather: v(40),
        expansion: v(0),
        opacity: v(1),
      },
    ],
  });
  const fire = createLayer(comp, "fluid", {
    ids,
    name: "Flames",
    end: GONE + 2,
    props: {
      width: 1920,
      height: 1080,
      detail: 512,
      seed: 9,
      sources: [
        createFluidSource(
          {
            name: "Word",
            layerId: word.id,
            amount: k([0, 0], [0.8, 1.3], [GONE - 0.2, 1.3], [GONE + 0.6, 0]),
            heat: k([0, 0], [0.8, 5], [GONE - 0.2, 5], [GONE + 0.6, 0]),
          },
          ids,
        ),
      ],
      lift: v(850),
      wind: k([0, p(20, 0)], [GONE, p(160, 0)]),
      swirl: v(0.6),
      turbulence: v(230),
      fade: v(1.3),
      cool: v(1.7),
      slow: v(0.8),
      look: {
        colors: FLAME.map((color, i) => ({ t: PLACES[i] as number, v: color })),
        by: "heat",
        cover: v(0.4),
        glow: v(1.15),
      },
    },
  });
  const spark = {
    look: { kind: "streak" as const, length: 0.05 },
    opacityOverLife: [
      { t: 0.6, v: 1 },
      { t: 1, v: 0 },
    ],
    colorOverLife: [
      { t: 0, v: "#fff3c4" },
      { t: 0.3, v: "#ffa126" },
      { t: 1, v: "#b3240a" },
    ],
    overlap: "add" as const,
  };
  const sparks = createLayer(comp, "particles", {
    ids,
    name: "Sparks",
    start: 0.4,
    end: GONE + 2,
    motionBlur: true,
    effects: [fx("glow", { radius: v(36), threshold: v(0.3) })],
    props: {
      ...spark,
      seed: 4,
      emitter: {
        shape: { kind: "layer", layerId: word.id, from: "edge" },
        position: v(p(0, 0)),
      },
      rate: k([0.4, 0], [1.2, 240], [GONE, 420], [GONE + 0.8, 0]),
      life: [0.6, 2],
      speed: [120, 520],
      direction: v(-80),
      spread: v(70),
      gravity: [60, -120],
      drag: 0.9,
      turbulence: { amount: v(110), scale: 220, speed: 0.7 },
      size: [2, 5],
    },
  });
  const dust = createLayer(comp, "particles", {
    ids,
    name: "Ash",
    blend: "screen",
    start: GONE,
    end: GONE + SWEEP + 2.6,
    props: {
      seed: 12,
      emitter: {
        shape: {
          kind: "layer",
          layerId: word.id,
          from: "area",
          color: true,
          sweep: { direction: 0, width: 0.16, progress: k([GONE, 0], [GONE + SWEEP, 1]) },
        },
        position: v(p(0, 0)),
      },
      rate: v(15000),
      life: [0.8, 2.6],
      speed: [30, 260],
      direction: v(-18),
      spread: v(60),
      gravity: [120, -60],
      turbulence: { amount: v(120), scale: 210, speed: 0.6 },
      size: [2, 6],
      sizeOverLife: [
        { t: 0.5, v: 1 },
        { t: 1, v: 0.3 },
      ],
      opacityOverLife: [
        { t: 0.4, v: 1 },
        { t: 1, v: 0 },
      ],
      // Glowing where it lets go, then ash.
      colorOverLife: [
        { t: 0, v: "#ffffff" },
        { t: 1, v: "#b9a9a0" },
      ],
      look: { kind: "circle", softness: 0.2 },
      overlap: "add",
      max: 60000,
    },
    effects: [fx("glow", { radius: v(26), threshold: v(0.25), intensity: v(1.4) })],
  });

  // ── the name, solid, in beams of light ─────────────────────────────────────
  const OPEN = 4.5;
  const copper = createMaterial(
    "copper",
    { name: "Copper", color: v("#c4622f"), roughness: v(0.3) },
    ids,
  );
  const side = createMaterial("steel", { name: "Dark steel", color: v("#4a3a34") }, ids);
  const edge = createMaterial("copper", { name: "Copper edge", roughness: v(0.08) }, ids);
  const objects: SceneObject[] = [];
  const obj = ((type, set) => {
    const o = createSceneObject(type, set, ids);
    objects.push(o);
    return o;
  }) as typeof createSceneObject;
  obj("text", {
    name: "Title",
    text: "CINDER",
    weight: 800,
    size: v(300),
    tracking: v(0.03),
    depth: v(70),
    bevel: { size: v(4), profile: "round", segments: 6 },
    position: v(s3(0, -110, 0)),
    rotation: k([OPEN, s3(0, -24, 0), "expoOut"], [9, s3(0, 9, 0)]),
    materials: { front: copper.id, side: side.id, bevel: edge.id },
  });
  const beam = (name: string, x: number, color: string, turn: [number, number]) =>
    obj("light", {
      name,
      light: "spot",
      position: v(s3(x, 1150, -1500)),
      rotation: k([OPEN, s3(-44, turn[0], 0), "easy"], [9, s3(-41, turn[1], 0)]),
      angle: v(13),
      softness: v(0.6),
      color: v(color),
      intensity: k([OPEN, 0, "easy"], [OPEN + 1.2, 46]),
      castShadow: true,
    });
  beam("Left beam", -1150, "#ffb27a", [-166, -152]);
  beam("Middle beam", 60, "#ffd9b0", [174, 186]);
  beam("Right beam", 1150, "#ff8f52", [166, 152]);
  obj("light", {
    name: "Front",
    light: "area",
    position: v(s3(-500, 420, 1100)),
    rotation: v(s3(-19, -24, 0)),
    size: v(p(1300, 360)),
    color: v("#ffe2c4"),
    intensity: k([OPEN + 0.4, 0, "easy"], [OPEN + 1.8, 2.4]),
  });
  const camera = obj("camera", {
    name: "Slow push",
    lens: v(50),
    position: k([OPEN, s3(0, -96, 2600), "expoOut"], [9, s3(0, -70, 2200)]),
  });
  const scene = {
    ...createScene({ name: "Cinder" }, ids),
    environment: {
      source: { kind: "studio" as const, preset: "contrast" as const },
      intensity: k([OPEN, 0.05], [OPEN + 1.6, 1.6]),
      rotation: k([OPEN, -30, "linear"], [9, 40]),
    },
    background: "#050304",
    ground: { y: v(-150), shadow: v(0.6), softness: v(0.5), reflection: v(0.22) },
    haze: { color: v("#0a0504"), density: v(0.13), beams: v(1.7), forward: 0.5 },
    objects: Object.fromEntries(objects.map((o) => [o.id, o])),
    objectOrder: objects.map((o) => o.id),
    materials: Object.fromEntries([copper, side, edge].map((m) => [m.id, m])),
  };
  const title = createLayer(comp, "scene", {
    ids,
    name: "Name",
    start: OPEN,
    end: 9,
    transform: { opacity: k([OPEN, 0, "easy"], [OPEN + 0.7, 1]) },
    props: {
      sceneId: scene.id,
      cameraId: camera.id,
      width: 1920,
      height: 1080,
      offset: OPEN,
      speed: 1,
    },
  });
  const smoke = createLayer(comp, "fluid", {
    ids,
    name: "Low smoke",
    start: OPEN,
    end: 9,
    blend: "screen",
    transform: { opacity: k([OPEN, 0, "easy"], [OPEN + 1.5, 0.5]) },
    props: {
      width: 2300,
      height: 1080,
      detail: 448,
      seed: 31,
      prewarm: 6,
      sources: [-900, -320, 280, 860].map((x, i) =>
        createFluidSource(
          {
            name: `Bank ${i + 1}`,
            position: v(p(x, i % 2 ? 470 : 430)),
            size: v(p(640, 150)),
            amount: v(1),
            heat: v(0.12),
          },
          ids,
        ),
      ),
      lift: v(120),
      wind: v(p(70, 0)),
      swirl: v(0.45),
      turbulence: v(45),
      fade: v(0.4),
      cool: v(0.5),
      slow: v(0.4),
      look: {
        colors: [
          { t: 0, v: "#6d4a38" },
          { t: 1, v: "#d9b296" },
        ],
        by: "density",
        cover: v(0.9),
        light: { direction: v(-90), amount: v(0.7), color: v("#ffc89a") },
        glow: v(0),
      },
    },
  });
  const embers = createLayer(comp, "particles", {
    ids,
    name: "Embers",
    start: 3.4,
    end: 9,
    transform: { opacity: k([3.4, 0, "easy"], [4.6, 1]) },
    effects: [fx("glow", { radius: v(34), threshold: v(0.3) })],
    props: {
      ...spark,
      seed: 20,
      look: { kind: "circle", softness: 0.35 },
      emitter: {
        shape: { kind: "box", size: v(p(2200, 40)) },
        position: v(p(0, 590)),
      },
      rate: v(34),
      prewarm: 5,
      life: [3, 7],
      speed: [80, 260],
      direction: v(-84),
      spread: v(40),
      gravity: [10, -20],
      turbulence: { amount: v(120), scale: 260, speed: 0.4 },
      depth: 1,
      size: [3, 8],
      opacityOverLife: [
        { t: 0, v: 0 },
        { t: 0.1, v: 1 },
        { t: 0.6, v: 0.8 },
        { t: 1, v: 0 },
      ],
    },
  });
  const line = (text: string, start: number, end: number, y: number, size: number) =>
    createLayer(comp, "text", {
      ids,
      name: text,
      start,
      end,
      transform: {
        position: v(p(960, y)),
        opacity: k([start, 0, "easy"], [start + 0.8, 1], [end - 0.4, 1], [end, end > 8.9 ? 1 : 0]),
      },
      props: {
        text,
        font: { token: "font.display" },
        weight: 400,
        size: v(size),
        tracking: k([start, 0.2, "expoOut"], [start + 1.8, 0.06]),
        align: "center",
        fill: v(CREAM),
      },
    });

  const layers: Layer[] = [
    title,
    smoke,
    word,
    dust,
    fire,
    sparks,
    embers,
    line("Single malt, smoked over oak", 6.4, 9, 905, 46),
    createLayer(comp, "adjustment", {
      ids,
      name: "Finish",
      effects: [
        fx("glow", { threshold: v(0.85), intensity: v(0.25), radius: v(46) }),
        fx("vignette", { amount: v(0.4), radius: v(0.9), softness: v(0.8) }),
        fx("grain", { amount: v(0.045), size: v(1.3) }),
      ],
    }),
  ];
  const result = commit(
    base,
    [
      { type: "composition.add", params: { composition: comp } },
      { type: "scene.add", params: { scene } },
      { type: "layer.add", params: { compositionId: comp.id, layers } },
    ],
    { actor: "user", ids },
  );
  if (!result.ok) throw new Error(`${result.error.message} (${result.error.path ?? ""})`);
  return { doc: result.doc, id: comp.id };
}
