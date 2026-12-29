/** Mock-ups on paper. */
import type { Vec3 } from "@rune/document";
import { Form, type P3 } from "./forms.ts";
import { APART, type Mockup } from "./kit.ts";

const cards: Mockup = {
  id: "cards",
  name: "Business cards",
  words: "card visiting stack stationery name",
  group: "Print",
  faces: [
    { id: "front", label: "Front", width: 1050, height: 675, kind: "print" },
    { id: "back", label: "Back", width: 1050, height: 675, kind: "print" },
  ],
  build(k) {
    k.backdrop("#31404a", { back: 8, rough: 0.9 });
    const [w, h, t] = [5.6, 3.6, 0.05];
    const edge = k.paint("matte", "Card edge", "#efece6");
    const front = k.printed("front", "Front", { roughness: { v: 0.6 } });
    const back = k.printed("back", "Back", { roughness: { v: 0.6 } });
    const block = k.paint("matte", "Plaster", "#566a75");
    k.solid(
      "box",
      "Block",
      [3.4, 2.7, 2.2],
      block,
      { at: [-2.6, 1.35, -1.2], turn: [0, 22, 0] },
      0.06,
    );
    // A pile that somebody has squared up in a hurry.
    for (let i = 0; i < 12; i++) {
      const n = Math.sin(i * 12.9) * 0.5;
      k.form("Card", new Form().slab(w, h, t, 0.06, 0, 4), [i === 11 ? back : edge, edge], {
        at: [2.5 + n * 0.09, t * (i + 0.5), 1.7 + Math.cos(i * 7.1) * 0.05],
        turn: [-90, -14 + n * 2.2, 0],
      });
    }
    k.form("Card", new Form().slab(w, h, t, 0.06, 0, 4), [front, edge], {
      at: [-1.75, 1.76, 0.62],
      turn: [-17, 22, 0],
    });
    k.light("sun", "Sun", [-8, 11, 6], [0, 0, 0], 2.8, "#ffeed6");
    k.soft([7, 8, 7], [0, 1, 0], 2.2, "#dbe7ff");
    k.view3({
      holds: [12.6, 7.8],
      to: [0.3, 1.2, 0.6],
      around: 6,
      above: 27,
      travel: 12,
      blur: 1.4,
    });
  },
};

const letter: Mockup = {
  id: "letterhead",
  name: "Letterhead",
  words: "stationery envelope card letter identity brand paper",
  group: "Print",
  faces: [
    { id: "letter", label: "Letter", width: 1240, height: 1754, kind: "print" },
    { id: "envelope", label: "Envelope", width: 1320, height: 660, kind: "print" },
    { id: "card", label: "Card", width: 1050, height: 675, kind: "print" },
  ],
  build(k) {
    k.floor("#b9654a", { roughness: { v: 0.95 } });
    const lie = (x: number, y: number, z: number, a: number) => ({
      at: [x, y, z] as Vec3,
      turn: [-90, a, 0] as Vec3,
    });
    k.sheet("letter", "Letter", 7.35, 10.4, lie(-1.9, 0.05, 0, 7), [
      { from: [-3.6, 1.6], to: [3.6, 1.9], wide: 0.5, high: 0.05 },
      { from: [-3.6, -1.7], to: [3.6, -1.5], wide: 0.5, high: 0.04 },
      { from: [2.4, -5.2], to: [3.9, -3.6], wide: 1.1, high: 0.34 },
    ]);
    const edge = k.paint("matte", "Paper edge", "#ece7de");
    k.form(
      "Envelope",
      new Form().slab(7.7, 3.85, 0.07, 0.05, 0.02, 3),
      [k.printed("envelope", "Envelope"), edge],
      lie(4.7, 0.08, -2.7, -9),
    );
    k.form(
      "Card",
      new Form().slab(3.4, 2.2, 0.05, 0.04, 0, 3),
      [k.printed("card", "Card", { roughness: { v: 0.6 } }), edge],
      lie(4.5, 0.05, 2.1, 5),
    );
    const brass = k.paint("gold", "Brass", "#d2a558", { roughness: { v: 0.3 } });
    k.solid(
      "cylinder",
      "Pen",
      [0.24, 5.2, 0.24],
      brass,
      {
        at: [7.3, 0.13, 2.6],
        turn: [90, -17, 0],
      },
      0.06,
    );
    const from: Vec3 = [-11, 13, -5];
    k.light("sun", "Sun", from, [0, 0, 0], 2.7, "#ffe6c4");
    k.leaves(from, [2, 0, -1], 3);
    k.soft([6, 13, 8], [0, 0, 0], 2, "#e4edff", [9, 9]);
    k.view3({ holds: [17, 12], to: [1.5, 0, -0.1], around: 0, above: 74, nearer: 0.06 });
  },
};

const poster: Mockup = {
  id: "poster",
  name: "Poster on the wall",
  words: "frame picture art print room interior bench",
  group: "Print",
  faces: [{ id: "poster", label: "Poster", width: 1240, height: 1754, kind: "print" }],
  build(k) {
    k.backdrop("#e2dcd0", { back: 3, round: 0.2 });
    const board = k.paint("matte", "Skirting", "#f3efe6");
    k.solid("box", "Skirting", [90, 1, 0.2], board, { at: [0, 0.5, -2.9] }, 0.04);
    const oak = k.paint("matte", "Oak", "#8d6238", { roughness: { v: 0.55 } });
    const [w, h] = [9.2, 13.01];
    k.form(
      "Poster",
      new Form().slab(w, h, 0.04, 0.01, 0, 2),
      [k.printed("poster", "Poster", { roughness: { v: 0.35 }, clearcoat: { v: 0.25 } }), oak],
      { at: [-1.4, 10.6, -2.82] },
    );
    for (const x of [-1, 1])
      k.solid(
        "box",
        "Frame",
        [0.3, h + 0.6, 0.4],
        oak,
        { at: [-1.4 + (x * (w + 0.3)) / 2, 10.6, -2.74] },
        0.03,
      );
    for (const y of [-1, 1])
      k.solid(
        "box",
        "Frame",
        [w + 0.6, 0.3, 0.4],
        oak,
        { at: [-1.4, 10.6 + (y * (h + 0.3)) / 2, -2.74] },
        0.03,
      );
    // A stool with two books and a jug with a branch in it.
    const seat = k.group("Stool", { at: [6.9, 0, 0.2] });
    k.solid("cylinder", "Seat", [3.9, 0.36, 3.9], oak, { parent: seat, at: [0, 5, 0] }, 0.1);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      k.solid("cylinder", "Leg", [0.26, 5.1, 0.26], oak, {
        parent: seat,
        at: [Math.sin(a) * 1.5, 2.45, Math.cos(a) * 1.5],
        turn: [-Math.cos(a) * 8, 0, Math.sin(a) * 8],
      });
    }
    const cloth = k.paint("matte", "Linen", "#3e5c63");
    const red = k.paint("matte", "Linen", "#c25b3c");
    k.solid(
      "box",
      "Book",
      [2.7, 0.42, 1.9],
      cloth,
      { parent: seat, at: [0.1, 5.4, 0], turn: [0, 14, 0] },
      0.03,
    );
    k.solid(
      "box",
      "Book",
      [2.4, 0.34, 1.7],
      red,
      { parent: seat, at: [0, 5.78, 0.05], turn: [0, -9, 0] },
      0.03,
    );
    const from: Vec3 = [-13, 21, 14];
    k.light("sun", "Sun", from, [0, 8, -3], 2.5, "#ffe9c9");
    k.leaves(from, [2.4, 12, -3], 5);
    k.soft([12, 12, 12], [0, 8, -3], 2, "#e2ebfa", [10, 10]);
    k.view3({ holds: [23, 18.4], to: [1, 9, -2], around: -7, above: 1, travel: 11, lens: 50 });
  },
};

const magazine: Mockup = {
  id: "magazine",
  name: "Magazine",
  words: "cover issue journal editorial zine",
  group: "Print",
  faces: [{ id: "cover", label: "Cover", width: 1350, height: 1755, kind: "print" }],
  build(k) {
    k.floor("#d9b13b", { roughness: { v: 0.95 } });
    const [w, h] = [7.6, 9.88];
    const paper = k.paint("matte", "Pages", "#f4f1ea");
    const all = k.group("Magazine", { at: [0, 0, 0], turn: [0, 13, 0] });
    // Pages rise a little from the back to the open side; the cover does not lie quite flat.
    const lift = (u: number) =>
      0.32 + 0.1 * Math.sin(u * Math.PI) + 0.2 * Math.max(0, u - 0.6) ** 2;
    const at =
      (up: number) =>
      (u: number, v: number): P3 => [
        (u - 0.5) * w,
        u < 0.05 ? 0.16 + (lift(0.05) + up - 0.16) * (u / 0.05) ** 0.4 : lift(u) + up,
        (0.5 - v) * h,
      ];
    k.form(
      "Cover",
      new Form().net(40, 6, at(APART)),
      [
        k.printed("cover", "Cover", {
          roughness: { v: 0.32 },
          clearcoat: { v: 0.35 },
          clearcoatRoughness: { v: 0.25 },
        }),
      ],
      { parent: all },
      60,
    );
    const body = new Form();
    const ring = (v: number): P3[] => [
      ...Array.from({ length: 21 }, (_, i): P3 => {
        const u = 0.03 + (i / 20) * 0.955;
        return [(u - 0.5) * w, lift(u), (0.5 - v) * h];
      }),
    ];
    body.net(20, 1, (u, v) => ring(0.006 + v * 0.988)[Math.round(u * 20)] as P3);
    const low = (v: number): P3[] => ring(v).map(([x, , z]) => [x, 0.01, z]);
    for (const v of [0.006, 0.994]) {
      body.net(
        20,
        1,
        (u, up) => {
          const i = Math.round(u * 20);
          return (up ? ring(v)[i] : low(v)[i]) as P3;
        },
        { flip: v > 0.5 },
      );
    }
    body.net(1, 1, (u, up) => {
      const v = 0.006 + u * 0.988;
      return (up ? ring(v)[20] : low(v)[20]) as P3;
    });
    k.form("Pages", body, [paper], { parent: all }, 30);
    const red = k.paint("plastic", "Tomato", "#d0361f", {
      roughness: { v: 0.25 },
      clearcoat: { v: 0.6 },
    });
    const green = k.paint("matte", "Stalk", "#3c6b2c");
    for (const [x, z, s] of [
      [6.6, -2.6, 2.1],
      [7.9, -0.7, 1.7],
    ] as const) {
      k.solid("sphere", "Tomato", [s, s * 0.84, s], red, { at: [x, s * 0.42, z] });
      for (let i = 0; i < 5; i++)
        k.solid("cone", "Leaf", [s * 0.13, s * 0.42, s * 0.05], green, {
          at: [x + Math.sin(i * 1.26) * s * 0.17, s * 0.84, z + Math.cos(i * 1.26) * s * 0.17],
          turn: [90, i * 72, 0],
        });
    }
    k.window([-10, 13, 4], [0, 0, 0], 3, "#fff0d6", 4, 3);
    k.soft([8, 10, 8], [0, 0, 0], 2, "#e6eeff");
    k.view3({ holds: [17, 12.2], to: [1.2, 0.2, -0.4], around: 0, above: 57, travel: 10 });
  },
};

const book: Mockup = {
  id: "book",
  name: "Book",
  words: "hardcover novel cover spine publishing library",
  group: "Print",
  faces: [
    { id: "cover", label: "Cover", width: 1200, height: 1800, kind: "print" },
    { id: "spine", label: "Spine", width: 240, height: 1800, kind: "print" },
  ],
  build(k) {
    k.backdrop("#a9b7a4", { back: 7 });
    const [w, h, d] = [6, 9, 1.2];
    const paper = k.paint("matte", "Pages", "#f0e8d6");
    const cloth = k.paint("matte", "Cloth", "#e9e2d2");
    const cover = k.printed("cover", "Cover", { roughness: { v: 0.55 } });
    const spine = k.printed("spine", "Spine", { roughness: { v: 0.55 } });
    const one = (at: Vec3, turn: Vec3, parent?: string) => {
      const all = k.group("Book", { at, turn, ...(parent && { parent }) });
      k.solid("box", "Pages", [w - 0.24, h - 0.3, d - 0.2], paper, {
        parent: all,
        at: [-0.02, 0, 0],
      });
      for (const z of [-1, 1])
        k.form(
          "Board",
          new Form().slab(w, h, 0.11, 0.04, 0.03, 3),
          [z > 0 ? cover : cloth, cloth],
          {
            parent: all,
            at: [0.06, 0, (z * (d - 0.1)) / 2],
            turn: [0, z > 0 ? 0 : 180, 0],
          },
        );
      // The back is slightly round and carries the title.
      k.form(
        "Spine",
        new Form()
          .net(12, 1, (u, v) => {
            const a = (u - 0.5) * 1.5;
            return [
              -w / 2 - 0.02 - (Math.cos(a) - Math.cos(0.75)) * 0.7,
              (v - 0.5) * h,
              ((u - 0.5) * d) as number,
            ];
          })
          .net(1, 1, (u, v) => [-w / 2 + 0.04, (v - 0.5) * h, (0.5 - u) * d], { material: 1 }),
        [spine, cloth],
        { parent: all },
        60,
      );
      return all;
    };
    one([-1.5, h / 2 + 1.24, 0.1], [0, 32, 0]);
    one([0.4, d / 2, 0.2], [-90, 74, 0]);
    const pale = k.paint("matte", "Plaster", "#d7ddd0");
    k.solid("sphere", "Ball", [2.6, 2.6, 2.6], pale, { at: [5.9, 1.3, 1.6] });
    k.solid("cone", "Cone", [2.6, 4.6, 2.6], pale, { at: [6.6, 2.3, -2.2] });
    k.light("sun", "Sun", [-7, 13, 10], [0, 3, 0], 2.8, "#fff0d8");
    k.soft([10, 8, 6], [0, 4, 0], 2, "#dfe9ff");
    k.view3({ holds: [17, 13], to: [0.7, 5.2, 0], around: 0, above: 10, travel: 18 });
  },
};

export const PRINT: readonly Mockup[] = [cards, letter, poster, magazine, book];
