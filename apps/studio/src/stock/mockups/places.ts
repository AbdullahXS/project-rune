/** Mock-ups in the street. */
import type { Vec3 } from "@rune/document";
import { dice, Form, type P2, type P3 } from "./forms.ts";
import type { Mockup } from "./kit.ts";

const sign: Mockup = {
  id: "shop-sign",
  name: "Shop sign",
  words: "store round bracket street hanging shopfront",
  group: "Places",
  faces: [{ id: "sign", label: "Sign", width: 1200, height: 1200, kind: "print" }],
  build(k) {
    const plaster = k.paint("matte", "Plaster", "#a8543c", { roughness: { v: 0.97 } });
    k.plane("House", [70, 60], plaster, { at: [0, 8, -4] });
    // A window with shutters, half in the picture.
    const white = k.paint("matte", "Window frame", "#efe8da");
    const blue = k.paint("matte", "Shutter", "#35524f", { roughness: { v: 0.7 } });
    const pane = k.paint("plastic", "Pane", "#1d2b33", { roughness: { v: 0.06 } });
    const w = k.group("Window", { at: [8.6, 7.6, -3.9] });
    k.solid("box", "Frame", [5.4, 9, 0.4], white, { parent: w }, 0.05);
    for (const [x, y] of [
      [-1.2, 2.1],
      [1.2, 2.1],
      [-1.2, -2.1],
      [1.2, -2.1],
    ] as const)
      k.solid("box", "Pane", [2.1, 3.9, 0.1], pane, { parent: w, at: [x, y, 0.18] });
    k.solid("box", "Sill", [6.2, 0.4, 1.1], white, { parent: w, at: [0, -4.7, 0.3] }, 0.05);
    const shutter = k.group("Shutter", { parent: w, at: [-4.3, 0, 0.1] });
    for (const x of [-1.25, 1.25])
      k.solid("box", "Stile", [0.32, 9, 0.28], blue, { parent: shutter, at: [x, 0, 0] });
    k.solid("box", "Slat", [2.3, 0.4, 0.1], blue, {
      parent: shutter,
      turn: [32, 0, 0],
      more: { copies: { kind: "grid", count: [1, 19, 1], gap: { v: [0, 0.395, -0.247] } } },
    });
    const iron = k.paint("steel", "Iron", "#2b2b2d", { roughness: { v: 0.55 } });
    const all = k.group("Sign", { at: [-3, 8.2, 0.4], turn: [0, 24, 0] });
    const r = 3.3;
    const round = (z: number, s: number, big = r): P3[] =>
      Array.from({ length: 96 }, (_, i) => {
        const a = (i / 96) * Math.PI * 2 * s;
        return [Math.cos(a) * big, Math.sin(a) * big, z];
      });
    const flat = (ring: P3[], s: number): P2[] =>
      ring.map(([x, y]) => [0.5 + (s * x) / r / 2, 0.5 + y / r / 2]);
    const [front, back] = [round(0.161, 1), round(-0.161, -1)];
    k.form(
      "Board",
      new Form().lid(front, 0, flat(front, 1)).lid(back, 0, flat(back, -1)),
      [k.printed("sign", "Sign", { roughness: { v: 0.38 }, clearcoat: { v: 0.4 } })],
      { parent: all },
    );
    k.form(
      "Hoop",
      new Form().net(
        96,
        6,
        (u, v) => {
          const profile: P2[] = [
            [r - 0.02, -0.16],
            [r + 0.02, -0.24],
            [r + 0.16, -0.24],
            [r + 0.2, 0],
            [r + 0.16, 0.24],
            [r + 0.02, 0.24],
            [r - 0.02, 0.16],
          ];
          const [q, z] = profile[Math.round(v * 6)] as P2;
          const a = u * Math.PI * 2;
          return [Math.cos(a) * q, Math.sin(a) * q, z];
        },
        { round: true },
      ),
      [iron],
      { parent: all },
      40,
    );
    for (const x of [-1.2, 1.2])
      k.solid("cylinder", "Chain", [0.1, 1.5, 0.1], iron, { parent: all, at: [x, r + 0.62, 0] });
    k.solid("box", "Arm", [8.6, 0.28, 0.28], iron, { parent: all, at: [-1.4, r + 1.4, 0] }, 0.04);
    k.solid("sphere", "Knob", [0.62, 0.62, 0.62], iron, { parent: all, at: [3, r + 1.4, 0] });
    const from: Vec3 = [-9, 20, 14];
    k.light("sun", "Sun", from, [0, 8, -3], 3, "#ffe8c2");
    k.leaves(from, [3, 13, -4], 4);
    k.soft([8, 8, 16], [0, 8, 0], 1.4, "#cfe0ff", [12, 12]);
    k.view3({ holds: [20, 13], to: [0.4, 8.4, -1], around: -6, above: -3, travel: 10, lens: 60 });
  },
};

const billboard: Mockup = {
  id: "billboard",
  name: "Billboard",
  words: "outdoor advertising road sky large hoarding",
  group: "Places",
  faces: [{ id: "board", label: "Board", width: 2400, height: 1000, kind: "print" }],
  build(k) {
    const sky = k.paint("light", "Sky", "#9cc4dc", {
      emissive: { color: { v: "#9cc4dc" }, intensity: { v: 0.72 } },
      color: { v: "#000000" },
    });
    k.plane("Sky", [260, 130], sky, { at: [0, 30, -60], more: { receiveShadow: false } });
    k.plane("Field", [260, 120], k.paint("matte", "Field", "#c7a24c", { roughness: { v: 1 } }), {
      at: [0, 0, -10],
      turn: [-90, 0, 0],
    });
    const far = k.paint("matte", "Far hills", "#7f9a8d");
    const near = k.paint("matte", "Hills", "#6e8255");
    for (const [x, z, a, b, m] of [
      [-34, -52, 70, 17, far],
      [30, -55, 92, 23, far],
      [-8, -44, 66, 8, near],
      [46, -42, 60, 11, near],
    ] as const)
      k.solid("sphere", "Hill", [a, b, 14], m, { at: [x, 0, z] });
    const roll = dice(12);
    const tree = k.paint("matte", "Tree", "#48603b");
    for (let i = 0; i < 16; i++) {
      const s = roll(2.2, 4.2);
      const x = -46 + i * 6.2 + roll(-2, 2);
      k.solid("cone", "Tree", [s * 0.62, s * 1.5, s * 0.62], tree, {
        at: [x, s * 0.72, -33 + roll(-3, 3)],
      });
    }
    const steel = k.paint("steel", "Steel", "#6d7176", { roughness: { v: 0.6 } });
    const wood = k.paint("matte", "Frame", "#dfe0de");
    const [w, h] = [19.2, 8];
    const all = k.group("Billboard", { at: [0, 8.8, 0], turn: [0, -14, 0] });
    k.solid("box", "Back", [w + 0.5, h + 0.5, 0.5], wood, { parent: all, at: [0, 0, -0.27] }, 0.04);
    k.plane("Poster", [w, h], k.printed("board", "Poster", { roughness: { v: 0.6 } }), {
      parent: all,
      at: [0, 0, 0.03],
    });
    k.solid("box", "Walkway", [w + 1, 0.16, 1.5], steel, {
      parent: all,
      at: [0, -h / 2 - 0.5, 0.6],
    });
    for (const x of [-6.4, 0, 6.4]) {
      k.solid("box", "Post", [0.55, 9.2, 0.55], steel, { parent: all, at: [x, -8.6, -0.8] });
      k.solid("cylinder", "Lamp arm", [0.12, 2.2, 0.12], steel, {
        parent: all,
        at: [x, h / 2 + 0.7, 0.8],
        turn: [62, 0, 0],
      });
      k.solid(
        "box",
        "Lamp",
        [1.2, 0.26, 0.5],
        steel,
        { parent: all, at: [x, h / 2 + 1.18, 1.82], turn: [24, 0, 0] },
        0.08,
      );
    }
    k.light("sun", "Sun", [-24, 30, 34], [0, 6, 0], 3.1, "#ffe9c4");
    k.view3({ holds: [31, 19], to: [0, 7.4, 0], around: -4, above: -2.4, travel: 12, lens: 40 });
  },
};

const stop: Mockup = {
  id: "bus-stop",
  name: "Poster at the bus stop",
  words: "citylight night street advertising lit rain outdoor",
  group: "Places",
  faces: [{ id: "poster", label: "Poster", width: 1185, height: 1750, kind: "print" }],
  build(k) {
    k.wall("#34445a", -12, { roughness: { v: 0.9 } });
    k.floor("#232a33", {
      roughness: { v: 0.2 },
      clearcoat: { v: 0.7 },
      clearcoatRoughness: { v: 0.16 },
    });
    // Windows of the house opposite.
    const roll = dice(5);
    const lamp = k.paint("light", "Window", "#ffc978", {
      emissive: { color: { v: "#ffb95e" }, intensity: { v: 0.9 } },
    });
    for (let y = 0; y < 3; y++)
      for (let x = 0; x < 9; x++)
        if (roll() > 0.6)
          k.plane("Lit window", [1.7, 2.7], lamp, { at: [-19 + x * 4.7, 8.5 + y * 5.4, -11.9] });
    const steel = k.paint("steel", "Frame", "#454b53", { roughness: { v: 0.42 } });
    const [w, h] = [7.45, 11];
    const all = k.group("Light box", { at: [-2.4, 7.3, 0], turn: [0, 17, 0] });
    k.solid("box", "Box", [w + 0.9, h + 1.1, 0.8], steel, { parent: all, at: [0, 0, -0.42] }, 0.12);
    k.plane("Poster", [w, h], k.lit("poster", "Poster", 1.05), { parent: all, at: [0, 0, 0.03] });
    k.solid("box", "Foot", [w * 0.7, 1.4, 0.5], steel, { parent: all, at: [0, -6.4, -0.42] });
    k.light("area", "Light of the poster", [-1.6, 7.3, 1.2], [1.4, 3, 12], 5, "#e8efff", {
      size: { v: [w, h] },
      castShadow: false,
    });
    // The shelter: a roof, a glass wall and a bench.
    const glass = k.paint("glass", "Glass", "#dfeef2", {
      thickness: { v: 0.1 },
      roughness: { v: 0.04 },
    });
    k.solid("box", "Roof", [15, 0.3, 5.4], steel, { at: [8.6, 14.3, -1.4] }, 0.1);
    k.solid("box", "Glass", [12.4, 10.6, 0.12], glass, {
      at: [9.4, 8.2, -3.6],
      more: { castShadow: false },
    });
    for (const x of [2.6, 15.4])
      k.solid("cylinder", "Post", [0.3, 14.3, 0.3], steel, { at: [x, 7.1, -3.6] });
    const oak = k.paint("matte", "Bench", "#9a6b3f", { roughness: { v: 0.5 } });
    for (const z of [-3, -2.3, -1.6])
      k.solid("box", "Bench", [8.4, 0.24, 0.56], oak, { at: [9.4, 3.1, z] }, 0.05);
    for (const x of [6.2, 12.6])
      k.solid("box", "Leg", [0.2, 3, 1.8], steel, { at: [x, 1.5, -2.3] });
    k.light("area", "Lamp in the roof", [8.6, 14, -1.2], [8.6, 0, -1], 14, "#ffdcae", {
      size: { v: [9, 0.6] },
    });
    k.light("area", "Street lamp", [-14, 18, 8], [-2, 2, 0], 16, "#ffbd74", {
      size: { v: [3, 3] },
    });
    k.view3({ holds: [25, 16.6], to: [2.6, 7.4, 0], around: -6, above: 2, travel: 9, lens: 45 });
  },
};

export const PLACES: readonly Mockup[] = [sign, billboard, stop];
