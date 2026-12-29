import {
  commit,
  createComposition,
  createDocument,
  createEffect,
  createLayer,
  createMaterial,
  createScene,
  createSceneObject,
  createTextAnimator,
  type IdFactory,
  type Layer,
  type Material,
  type RuneDocument,
  type SceneObject,
  type SceneTextAnimator,
  sequentialIds,
  type Vec2,
  type Vec3,
} from "@rune/document";
import { EASINGS, type EasingName } from "@rune/motion";

/**
 * Acceptance film of stage 3 (ADR-0020): an advert for an invented perfume. One 3D scene, filmed
 * by three cameras, built with the operations a person uses in Studio: glass, gold, soft shadow,
 * lens blur, letters turning in space, and effects over it all.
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

const CREAM = "#f4e6d0";

export function vesperFilm(ids: IdFactory = sequentialIds("vesper")): {
  doc: RuneDocument;
  id: string;
} {
  let doc = createDocument({ name: "Vesper", ids, now: "2026-01-01T00:00:00.000Z" });
  const comp = createComposition({ ids, name: "Vesper film", duration: 9, background: "#07050a" });

  // ── what things are made of ────────────────────────────────────────────────
  const materials: Material[] = [];
  const mat = (...args: Parameters<typeof createMaterial>) => {
    const m = createMaterial(args[0], args[1], ids);
    materials.push(m);
    return m.id;
  };
  const glass = mat("glass", { name: "Bottle", thickness: v(60), roughness: v(0.02) });
  const amber = mat("plastic", {
    name: "Perfume",
    color: v("#b4530f"),
    roughness: v(0.12),
    clearcoat: v(1),
    clearcoatRoughness: v(0.05),
    emissive: { color: v("#a03c08"), intensity: v(0.35) },
  });
  const gold = mat("gold", { name: "Gold", roughness: v(0.16) });
  const satin = mat("gold", { name: "Satin gold", roughness: v(0.36) });
  const bright = mat("gold", { name: "Gold edge", roughness: v(0.06) });
  const stone = mat("matte", { name: "Stone", color: v("#1c1216"), roughness: v(0.62) });

  // ── the set ────────────────────────────────────────────────────────────────
  const objects: SceneObject[] = [];
  const obj = ((type, set) => {
    const o = createSceneObject(type, set, ids);
    objects.push(o);
    return o;
  }) as typeof createSceneObject;

  const bottle = obj("group", { name: "Bottle" });
  const inside = { parentId: bottle.id };
  obj("shape", {
    ...inside,
    name: "Perfume",
    shape: "box",
    size: v(s3(238, 262, 78)),
    radius: v(20),
    position: v(s3(0, -34, 0)),
    material: amber,
  });
  obj("shape", {
    ...inside,
    name: "Glass",
    shape: "box",
    size: v(s3(300, 370, 132)),
    radius: v(30),
    material: glass,
  });
  obj("shape", {
    ...inside,
    name: "Collar",
    shape: "cylinder",
    size: v(s3(104, 20, 104)),
    radius: v(4),
    position: v(s3(0, 194, 0)),
    material: bright,
  });
  const cap = obj("shape", {
    ...inside,
    name: "Cap",
    shape: "cylinder",
    size: v(s3(126, 116, 126)),
    radius: v(9),
    position: v(s3(0, 262, 0)),
    material: gold,
  });
  const faces = { front: gold, side: satin, bevel: bright };
  obj("text", {
    ...inside,
    name: "Label",
    text: "VESPER",
    weight: 600,
    size: v(40),
    tracking: v(0.16),
    depth: v(4),
    bevel: { size: v(0.7), profile: "round", segments: 4 },
    position: v(s3(3, -20, 69)),
    materials: faces,
  });
  obj("shape", {
    name: "Plinth",
    shape: "cylinder",
    size: v(s3(560, 70, 560)),
    radius: v(5),
    position: v(s3(0, -220, 0)),
    material: stone,
  });
  obj("shape", {
    name: "Plinth ring",
    shape: "cylinder",
    size: v(s3(568, 8, 568)),
    radius: v(3),
    position: v(s3(0, -204, 0)),
    material: bright,
  });
  // One sphere, scattered: the drops drift around the bottle.
  const drift = obj("group", {
    name: "Gold dust",
    rotation: k([0, s3(0, 0, 0), "linear"], [9, s3(0, 70, 0)]),
  });
  obj("shape", {
    name: "Grain of gold",
    parentId: drift.id,
    shape: "sphere",
    size: v(s3(16, 16, 16)),
    material: bright,
    position: v(s3(0, 90, 0)),
    copies: {
      kind: "scatter",
      count: 70,
      box: v(s3(1500, 640, 1100)),
      seed: 11,
      turn: 0,
      scale: [0.2, 1],
    },
  });

  const letters = (name: string, share: number, start: number): SceneTextAnimator => {
    const { id } = createTextAnimator({ name }, ids);
    return {
      id,
      name,
      selector: {
        unit: "letter",
        shape: "ramp-up",
        start: v(start),
        end: v(0.8),
        offset: k([5.7, -0.8, "out"], [7.5, 1]),
        amount: v(1),
      },
      rotation: v(s3(0, 170 * share, 0)),
      position: v(s3(0, 0, -160 * share)),
    };
  };
  obj("text", {
    name: "Title",
    text: "VESPER",
    weight: 700,
    size: v(196),
    tracking: v(0.02),
    depth: v(34),
    bevel: { size: v(3.4), profile: "round", segments: 6 },
    position: v(s3(-680, 40, 0)),
    rotation: k([5.4, s3(-4, 16, 0), "out"], [9, s3(-4, 5, 0)]),
    materials: faces,
    animators: [
      { ...letters("Letters turn", 0.35, 0), scale: v(s3(0, 0, 0)) },
      letters("Letters turn settle", 0.65, 0.44),
    ],
  });

  // ── light ──────────────────────────────────────────────────────────────────
  const lamp = (
    name: string,
    at: Vec3,
    turn: Vec3,
    size: Vec2,
    color: string,
    n: number,
    shadow = false,
  ) =>
    obj("light", {
      name,
      light: "area",
      position: v(at),
      rotation: v(turn),
      size: v(size),
      color: v(color),
      intensity: v(n),
      castShadow: shadow,
    });
  lamp("Evening", s3(-900, 620, 700), s3(-28, -52, 0), p(520, 520), "#ffd0a0", 4.5, true);
  lamp("Edge", s3(900, 260, -620), s3(-13, 124.5, 0), p(180, 1100), "#ff9d6b", 4);
  lamp("Back", s3(-700, 340, -760), s3(-18, -137.3, 0), p(160, 900), "#8f7bff", 2.5);

  // ── cameras ────────────────────────────────────────────────────────────────
  const aim = obj("group", { name: "Look at", position: v(s3(-325, 24, 0)) });
  const close = obj("camera", {
    name: "Close",
    lens: v(90),
    position: k([0, s3(250, 372, 640), "linear"], [2.7, s3(60, 300, 700)]),
    rotation: k([0, s3(-12.5, 21.5, 0), "linear"], [2.7, s3(-8, 5, 0)]),
    blur: {
      fStop: v(3.2),
      focus: { kind: "distance", distance: k([0, 440, "easy"], [1.5, 640], [2.7, 650]) },
    },
  });
  const round = obj("camera", {
    name: "Around",
    lens: v(65),
    targetId: obj("group", { name: "Middle", position: v(s3(190, 40, 0)) }).id,
    position: {
      ...k([2.6, s3(-1050, 150, 1150), "easy"], [5.5, s3(260, 330, 1500)]),
    },
    blur: { fStop: v(3.5), focus: { kind: "object", objectId: cap.id } },
  });
  const wide = obj("camera", {
    name: "Final",
    lens: v(60),
    targetId: aim.id,
    position: k(
      [5.4, s3(-150, 210, 2250), "expoOut"],
      [7.4, s3(-300, 170, 2720), "linear"],
      [9, s3(-310, 166, 2660)],
    ),
    blur: { fStop: v(4), focus: { kind: "object", objectId: cap.id } },
  });

  const scene = {
    ...createScene({ name: "Vesper" }, ids),
    environment: {
      source: { kind: "studio" as const, preset: "soft" as const },
      intensity: v(0.55),
      rotation: k([0, -20, "linear"], [9, 40]),
    },
    background: "#0b070c",
    ground: { y: v(-255), shadow: v(0.7), softness: v(0.7), reflection: v(0.3) },
    objects: Object.fromEntries(objects.map((o) => [o.id, o])),
    objectOrder: objects.map((o) => o.id),
    materials: Object.fromEntries(materials.map((m) => [m.id, m])),
  };

  // ── layers ─────────────────────────────────────────────────────────────────
  const shot = (name: string, cameraId: string, start: number, end: number) =>
    createLayer(comp, "scene", {
      ids,
      name,
      start,
      end,
      props: { sceneId: scene.id, cameraId, width: 1920, height: 1080, offset: start, speed: 1 },
    });
  const fx = ((type, params) => createEffect(type, params, ids)) as typeof createEffect;
  const words = (text: string, start: number, end: number, x: number, y: number, size: number) =>
    createLayer(comp, "text", {
      ids,
      name: text,
      start,
      end,
      transform: {
        position: v(p(x, y)),
        opacity: k(
          [start + 0.1, 0, "easy"],
          [start + 0.8, 1, "linear"],
          [end - 0.5, 1, "easy"],
          [end - 0.02, end > 8.9 ? 1 : 0],
        ),
      },
      props: {
        text,
        font: { token: "font.display" },
        weight: 400,
        size: v(size),
        tracking: k([start, 0.14, "expoOut"], [start + 1.6, 0.03]),
        align: "center",
        fill: v(CREAM),
      },
    });
  const layers: Layer[] = [
    shot("Close", close.id, 0, 2.6),
    shot("Around", round.id, 2.6, 5.4),
    shot("Final", wide.id, 5.4, 9),
    words("An evening, kept.", 3.1, 5.3, 1480, 560, 52),
    words("Eau de parfum", 6.9, 9, 640, 690, 40),
    createLayer(comp, "adjustment", {
      ids,
      name: "Finish",
      effects: [
        fx("glow", { threshold: v(0.86), intensity: v(0.22), radius: v(40) }),
        fx("vignette", { amount: v(0.42), radius: v(0.85), softness: v(0.8) }),
        fx("grain", { amount: v(0.05), size: v(1.3) }),
      ],
    }),
  ];

  const result = commit(
    doc,
    [
      { type: "composition.add", params: { composition: comp } },
      { type: "scene.add", params: { scene } },
      { type: "layer.add", params: { compositionId: comp.id, layers } },
    ],
    { actor: "user", ids },
  );
  if (!result.ok) throw new Error(`${result.error.message} (${result.error.path ?? ""})`);
  doc = result.doc;
  return { doc, id: comp.id };
}
