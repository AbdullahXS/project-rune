/** Video, second shelf: edits with pictures, titles and captions that wait for footage. */
import type { Vec2 } from "@rune/document";
import { type Art, dice, type Ink, type Part } from "../art.ts";
import type { PictureKey } from "../pictures.ts";
import { type Reel, settle, steady } from "./reel.ts";

type Film = (r: Reel) => void;
const f = (v: number) => Math.round(v * 10) / 10;
const drawn = (name: string, width: number, height: number, parts: Part[]): Art => ({
  name,
  width: Math.max(1, f(width)),
  height: Math.max(1, f(height)),
  parts,
});
const sheet = (r: Reel) => ({ x: 0, y: 0, w: r.W, h: r.H });

// ── a supper in four cuts ─────────────────────────────────────────────────────

/** Each step is a picture and one short order; the clock runs along the edge. */
export const supper: Film = (r) => {
  const { W, H, u } = r;
  const m = Math.min(W, H) * 0.075;
  // How bright a picture is decides how much of it has to be held back under the words.
  const shots: [PictureKey, string, string, Vec2, boolean][] = [
    ["pumpkins", "Take the\ncrooked one", "0:00", [0.5, 0.9], false],
    ["kale", "Tear.\nNever cut", "0:12", [0.5, 0.4], false],
    ["fire", "Hot, and\nleave it alone", "0:20", [0.5, 1], false],
    ["melon", "Something\ncold after", "0:55", [0.5, 0], true],
  ];
  const each = 2.4;
  shots.forEach(([key, words, clock, focus, bright], i) => {
    const from = i * each;
    r.picture({ name: `Shot ${i + 1}`, in: from, out: from + each }, key, sheet(r), {
      focus,
      zoom: i % 2 ? [1.14, 1] : [1, 1.14],
    });
    r.add(
      "shape",
      { name: "Shade", in: from, out: from + each },
      { size: { v: [W, H] }, fill: { v: "#1a0d05" } },
      { opacity: { v: bright ? 0.26 : 0.06 } },
    );
    const lines = words.split("\n");
    const size = r.most(lines, W - m * 2, u * 21, 800, -0.04);
    // The words stand on the lower part, which darkens towards the edge.
    const deep = size * 2 + m * 2.6;
    r.add(
      "shape",
      { name: "Ground of the words", in: from, out: from + each },
      {
        size: { v: [W, deep] },
        fill: { v: "#1a0d05" },
        fillGradient: {
          type: "linear",
          angle: 180,
          stops: [
            { color: "#1a0d0500", at: 0 },
            { color: bright ? "#1a0d05c4" : "#1a0d0580", at: 38 },
            { color: bright ? "#1a0d05ee" : "#1a0d05cc", at: 100 },
          ],
        },
      },
      { position: { v: [W / 2, H - deep / 2] } },
    );
    r.letters(
      { name: `Words ${i + 1}`, in: from + 0.12, out: from + each },
      words,
      [m, H - m - size * 2],
      {
        size,
        ink: "bg",
        weight: 800,
        unit: "word",
        over: 0.6,
        from: [0, 0.5],
        tracking: -0.04,
        leading: 0.94,
      },
    );
    r.line({ name: "Clock", in: from, out: from + each, move: "cut" }, clock, [m, m], {
      size: u * 5.4,
      ink: "bg",
      weight: 600,
      font: "body",
    });
  });
  const last = shots.length * each;
  r.add(
    "shape",
    { name: "Clock hand", in: 0, out: last },
    { size: { v: [W, u * 1.2] }, fill: { v: { token: "color.accent" } } },
    {
      anchor: { v: [-W / 2, 0] },
      position: { v: [0, u * 0.6] },
      scale: steady(0, [0.001, 1], last, [1, 1]),
    },
  );
  r.block({ name: "End card", in: last - 0.05, move: "wipe" }, "accent", sheet(r));
  const end = ["Fire pumpkin,", "torn kale, melon"];
  const size = r.most(end, W - m * 2, u * 16, 800, -0.04);
  r.letters({ name: "Dish", in: last + 0.35 }, end.join("\n"), [m, H * 0.5 - size * 1.1], {
    size,
    ink: "onAccent",
    weight: 800,
    unit: "word",
    over: 0.7,
    tracking: -0.04,
    leading: 0.98,
  });
  r.line(
    { name: "Recipe", in: last + 0.9, move: "fade" },
    "For four, one hour, one pan",
    [m, H * 0.5 + size * 1.15],
    { size: u * 4.6, ink: "onAccent", weight: 500, font: "body" },
  );
};

// ── postcards ─────────────────────────────────────────────────────────────────

/** Prints fall on a table; the last one lands in front. */
export const postcards: Film = (r) => {
  const { W, H, u } = r;
  const tall = H > W * 1.1;
  const side = tall ? W * 0.62 : H * 0.62;
  const cards: [PictureKey, number, number, number][] = tall
    ? [
        ["bay", 0.36, 0.24, -8],
        ["shutters", 0.66, 0.42, 7],
        ["parasols", 0.34, 0.6, -4],
        ["jetty", 0.6, 0.78, 5],
      ]
    : [
        ["bay", 0.2, 0.42, -9],
        ["shutters", 0.43, 0.6, 5],
        ["parasols", 0.65, 0.4, -4],
        ["jetty", 0.8, 0.6, 8],
      ];
  cards.forEach(([key, x, y, turn], i) => {
    const t = 0.3 + i * 1.5;
    const w = side * 0.88;
    const from = r.frame(t);
    const to = r.frame(t + 0.45);
    const base = r.add(
      "null",
      { name: `Print ${i + 1}`, in: t },
      {},
      {
        position: settle(from, [W * x + u * 8, H * y - H * 0.7], to, [W * x, H * y]),
        rotation: settle(from, turn * 3.4, to, turn),
        scale: settle(from, [1.35, 1.35], to, [1, 1]),
      },
    );
    const on = { parentId: base };
    r.add(
      "shape",
      { name: "Shadow", in: t },
      { size: { v: [w, w * 1.18] }, fill: { v: "#000000" } },
      { position: { v: [u * 0.6, u * 1.4] }, opacity: { v: 0.22 } },
      on,
    );
    r.add(
      "shape",
      { name: "Paper", in: t },
      { size: { v: [w, w * 1.18] }, radius: { v: u * 0.6 }, fill: { v: "#fbfaf5" } },
      { position: { v: [0, 0] } },
      on,
    );
    const p = w * 0.88;
    const matte = r.add(
      "shape",
      { name: "Window", in: t },
      { size: { v: [p, p] }, fill: { v: "#ffffff" } },
      { position: { v: [0, -w * 0.09] } },
      on,
    );
    r.print(
      { name: `Picture ${i + 1}`, in: t },
      key,
      p,
      { position: { v: [0, -w * 0.09] } },
      { ...on, matte: { layerId: matte, mode: "alpha" } },
    );
  });
  const t = 6.5;
  const lines = tall ? ["Back on", "Sunday,", "maybe"] : ["Back on Sunday,", "maybe"];
  const size = r.most(lines, W * 0.7, u * 17, 700, -0.03);
  const h = size * lines.length * 1.02 + u * 12;
  const w = W * 0.7 + u * 12;
  r.block(
    { name: "Card", in: t, move: "grow" },
    "accent",
    { x: (W - w) / 2, y: (H - h) / 2, w, h },
    u,
  );
  r.letters(
    { name: "Words", in: t + 0.3 },
    lines.join("\n"),
    [(W - w) / 2 + u * 6, (H - h) / 2 + u * 5],
    { size, ink: "onAccent", weight: 700, unit: "word", over: 0.8, tracking: -0.03, leading: 1.02 },
  );
};

// ── one chart ─────────────────────────────────────────────────────────────────

/** A question, bars that answer it, and what follows from them. */
export const oneChart: Film = (r) => {
  const { W, H, u } = r;
  const m = Math.min(W, H) * 0.08;
  const tall = H > W;
  const q = tall
    ? ["Who is", "still on", "the night", "bus?"]
    : ["Who is still on", "the night bus?"];
  const big = r.most(q, W - m * 2, u * 19, 700, -0.04);
  r.letters({ name: "Question", in: 0.2, out: 2.6 }, q.join("\n"), [m, (H - big * q.length) / 2], {
    size: big,
    weight: 700,
    unit: "word",
    over: 0.9,
    tracking: -0.04,
    leading: 1,
  });
  const rows: [string, number, Ink][] = [
    ["Nurses", 31, "accent"],
    ["Bakers", 22, "text"],
    ["Cleaners", 19, "text"],
    ["Musicians", 11, "text"],
    ["Lovers", 9, "text"],
    ["One dog", 1, "text"],
  ];
  const top = H * (tall ? 0.24 : 0.25);
  const step = (H - top - m) / rows.length;
  const label = u * (tall ? 27 : 30);
  const space = W - m * 2 - label - u * 16;
  r.line({ name: "Title", in: 2.7, move: "up" }, "Line N4, 3:10 on a Tuesday", [m, m], {
    size: r.fit("Line N4, 3:10 on a Tuesday", W - m * 2, u * 6.4, 0.54),
    weight: 700,
  });
  rows.forEach(([name, n, ink], i) => {
    const t = 3 + i * 0.28;
    const y = top + step * i;
    const w = Math.max(u * 1.4, (n / 31) * space);
    r.line({ name, in: t }, name, [m, y + step * 0.5 - u * 3], {
      size: u * 5,
      weight: 600,
      font: "body",
    });
    r.add(
      "shape",
      { name: `${name}, bar`, in: t },
      { size: { v: [w, step * 0.62] }, fill: { v: { token: `color.${ink}` } } },
      {
        anchor: { v: [-w / 2, 0] },
        position: { v: [m + label, y + step * 0.5] },
        scale: settle(r.frame(t), [0.001, 1], r.frame(t + 0.8), [1, 1]),
      },
    );
    r.line(
      { name: `${name}, number`, in: t + 0.5, move: "fade" },
      `${n}`,
      [m + label + w + u * 2.4, y + step * 0.5 - u * 3],
      { size: u * 5, weight: 700 },
    );
  });
  const t = 7.6;
  r.block({ name: "Ground", in: t, move: "wipe" }, "accent", sheet(r));
  const a = tall
    ? ["Half of", "them were", "on their", "way to you."]
    : ["Half of them were", "on their way to you."];
  const s2 = r.most(a, W - m * 2, u * 17, 700, -0.04);
  r.letters({ name: "Answer", in: t + 0.4 }, a.join("\n"), [m, (H - s2 * a.length) / 2], {
    size: s2,
    ink: "onAccent",
    weight: 700,
    unit: "word",
    over: 1,
    tracking: -0.04,
    leading: 1,
  });
};

// ── a festival opens ──────────────────────────────────────────────────────────

/** Fast cuts between fields of colour and pictures in one ink. */
export const opener: Film = (r) => {
  const { W, H, u } = r;
  const beat = 0.5;
  const cuts: [string, Ink, PictureKey | null][] = [
    ["THREE", "accent", null],
    ["", "text", "surf"],
    ["NIGHTS", "pop", null],
    ["", "accent", "palms"],
    ["ONE", "text", null],
    ["FIELD", "accent", null],
    ["", "pop", "balloon"],
    ["NO", "bg", null],
    ["", "text", "stars"],
    ["SLEEP", "accent", null],
  ];
  cuts.forEach(([word, ground, key], i) => {
    const cue = { in: i * beat, out: (i + 1) * beat, move: "cut" as const };
    r.block({ name: `Field ${i + 1}`, ...cue }, ground, sheet(r));
    if (key) {
      r.picture({ name: `Picture ${i + 1}`, ...cue }, key, sheet(r), {
        zoom: i % 4 === 1 ? [1.25, 1.12] : [1.05, 1.18],
      });
      r.add(
        "shape",
        { name: "Ink", ...cue },
        {
          size: { v: [W, H] },
          fill: { v: { token: `color.${ground === "text" ? "pop" : ground}` } },
        },
        {},
        { blend: "multiply" },
      );
      return;
    }
    const size = r.most([word], W * 0.88, H * 1.1, 900, -0.05);
    const ink: Ink = ground === "accent" ? "onAccent" : ground === "text" ? "bg" : "text";
    r.line({ name: word, ...cue, move: "push" }, word, [W / 2, H / 2 - size * 0.44], {
      size,
      ink,
      weight: 900,
      centre: true,
    });
  });
  const t = cuts.length * beat;
  r.block({ name: "End", in: t, move: "cut" }, "bg", sheet(r));
  const lines = H > W ? ["HEU", "KLANG"] : ["HEUKLANG"];
  const size = r.most(lines, W * 0.86, H * 0.5, 900, -0.05);
  r.letters(
    { name: "Name", in: t + 0.05 },
    lines.join("\n"),
    [W * 0.06, H * 0.5 - size * lines.length * 0.62],
    { size, ink: "accent", weight: 900, over: 0.5, from: [0, 1], tracking: -0.05, leading: 0.9 },
  );
  r.line(
    { name: "When", in: t + 0.6, move: "fade" },
    "2 to 4 July, Lower Meadow",
    [W * 0.065, H * 0.5 + size * lines.length * 0.36],
    { size: r.fit("2 to 4 July, Lower Meadow", W * 0.86, u * 6, 0.54), weight: 600, font: "body" },
  );
};

// ── a thing for sale ──────────────────────────────────────────────────────────

/** One photograph seen from four distances, then the price. */
export const closeUp: Film = (r) => {
  const { W, H, u } = r;
  const m = Math.min(W, H) * 0.08;
  const looks: [string, Vec2, Vec2][] = [
    ["Look at the rim.", [0.66, 0.42], [2.5, 2.7]],
    ["A thumb was here.", [0.52, 0.55], [2.2, 2.0]],
    ["It leans a little.", [0.62, 0.6], [1.5, 1.6]],
  ];
  looks.forEach(([words, focus, zoom], i) => {
    const t = i * 2;
    r.picture({ name: `Close ${i + 1}`, in: t, out: t + 2 }, "mug", sheet(r), { focus, zoom });
    const size = r.fit(words, W - m * 2, u * 7.4, 0.52);
    r.letters({ name: words, in: t + 0.2, out: t + 2 }, words, [m, m], {
      size,
      ink: "text",
      weight: 400,
      unit: "word",
      over: 0.6,
      from: [0, 0.4],
    });
  });
  const t = 6;
  const tall = H > W;
  r.block({ name: "Ground", in: t, move: "cut" }, "bg", sheet(r));
  r.picture(
    { name: "Whole", in: t },
    "mug",
    tall ? { x: 0, y: 0, w: W, h: H * 0.6 } : { x: W * 0.46, y: 0, w: W * 0.54, h: H },
    { focus: [0.62, 0.55], zoom: [1.08, 1] },
  );
  const y = tall ? H * 0.6 + m * 0.8 : m;
  r.letters({ name: "Name", in: t + 0.3 }, "Thumb\nmug", [m, y], {
    size: r.most(["Thumb"], tall ? W * 0.6 : W * 0.36, u * 17, 400, -0.03),
    weight: 400,
    unit: "line",
    over: 0.7,
    tracking: -0.03,
    leading: 1,
  });
  r.line(
    { name: "Price", in: t + 0.9, move: "fade" },
    "€34, and never two alike",
    [m, H - m - u * 5],
    {
      size: r.fit("€34, and never two alike", tall ? W - m * 2 : W * 0.36, u * 4.8, 0.5),
      weight: 500,
      font: "body",
      ink: "muted",
    },
  );
};

// ── a quiet opening ───────────────────────────────────────────────────────────

/** Slow pictures that melt into each other, and a title that takes its time. */
export const documentary: Film = (r) => {
  const { W, H, u } = r;
  const shots: [PictureKey, Vec2][] = [
    ["stars", [0.5, 0.45]],
    ["ridges", [0.5, 0.5]],
    ["forest", [0.5, 0.4]],
  ];
  shots.forEach(([key, focus], i) => {
    const t = i * 3.2;
    const last = i === shots.length - 1;
    r.picture(
      {
        name: `Shot ${i + 1}`,
        in: Math.max(0, t - (i ? 1 : 0)),
        ...(last ? {} : { out: t + 3.4 }),
        move: i ? "fade" : "cut",
      },
      key,
      sheet(r),
      { focus, zoom: [1, 1.12] },
    );
  });
  r.add(
    "shape",
    { name: "Dusk", in: 0 },
    { size: { v: [W, H] }, fill: { v: "#05080a" } },
    {
      opacity: {
        v: 0.42,
        keys: [
          { t: 0, v: 1 },
          { t: 1.4, v: 0.3 },
          { t: 6.4, v: 0.3 },
          { t: 8, v: 0.52 },
        ],
      },
    },
  );
  const say = (words: string, from: number, to: number) => {
    const size = r.fit(words, W * 0.8, u * 5, 0.48);
    r.line({ name: words, in: from, out: to, move: "fade" }, words, [W / 2, H * 0.8], {
      size,
      ink: "text",
      weight: 400,
      font: "body",
      centre: true,
    });
  };
  say("For eleven months nobody comes up here.", 0.9, 3.2);
  say("Then, one night in May, they all do.", 3.7, 6.3);
  const lines = H > W ? ["The", "Walking", "Salamanders"] : ["The Walking", "Salamanders"];
  const size = r.most(lines, W * 0.8, u * 21, 400, 0);
  r.letters(
    { name: "Title", in: 7 },
    lines.join("\n"),
    [W / 2, H / 2 - size * lines.length * 0.55],
    {
      size,
      ink: "text",
      weight: 400,
      centre: true,
      over: 2,
      from: [0, 0],
      tracking: 0,
      leading: 1.05,
    },
  );
};

// ── an audiogram ──────────────────────────────────────────────────────────────

/** A voice as bars and the sentence it says. */
export const audiogram: Film = (r) => {
  const { W, H, u, comp } = r;
  const m = Math.min(W, H) * 0.08;
  const tall = H > W;
  const roll = dice(8);
  const n = tall ? 28 : 46;
  const step = (W - m * 2) / n;
  const base = H * (tall ? 0.68 : 0.72);
  const high = H * (tall ? 0.16 : 0.22);
  for (let i = 0; i < n; i++) {
    // Loud in the middle of a phrase, almost still between two.
    const keys = Array.from({ length: 21 }, (_, k) => {
      const t = r.frame((k / 20) * comp.duration);
      const phrase = 0.25 + 0.75 * Math.abs(Math.sin(k * 0.78));
      return {
        t,
        v: [
          1,
          Math.max(0.06, roll(0.1, 1) * phrase * (0.45 + 0.55 * Math.sin((i / n) * Math.PI))),
        ] as Vec2,
      };
    });
    r.add(
      "shape",
      { name: `Bar ${i + 1}`, in: 0 },
      {
        size: { v: [step * 0.56, high] },
        radius: { v: step * 0.28 },
        fill: { v: { token: `color.${i % 9 === 4 ? "pop" : "accent"}` } },
      },
      { position: { v: [m + step * (i + 0.5), base] }, scale: { v: [1, 0.3], keys } },
    );
  }
  r.line({ name: "Show", in: 0, move: "cut" }, "Lamps Still On, episode 31", [m, m], {
    size: u * 4.6,
    weight: 600,
    font: "body",
  });
  const said: [number, number, string][] = tall
    ? [
        [0.2, 3.2, "At four\nthe city\nbelongs to\nthe bakers"],
        [3.3, 6.4, "and to one\nman who\nfeeds the\npigeons"],
        [6.5, 10, "before they\nare awake."],
      ]
    : [
        [0.2, 3.2, "At four the city\nbelongs to the bakers"],
        [3.3, 6.4, "and to one man\nwho feeds the pigeons"],
        [6.5, 10, "before they\nare awake."],
      ];
  const longest = said.flatMap(([, , t]) => t.split("\n"));
  const size = r.most(longest, W - m * 2, u * (tall ? 15 : 14), 700, -0.03);
  for (const [from, to, words] of said)
    r.letters(
      { name: words.replaceAll("\n", " ").slice(0, 40), in: from, out: to },
      words,
      [m, H * (tall ? 0.15 : 0.18)],
      {
        size,
        weight: 700,
        unit: "word",
        over: 1.5,
        from: [0, 0.15],
        tracking: -0.03,
        leading: 1.04,
      },
    );
  r.line({ name: "Guest", in: 0, move: "cut" }, "Oona Kerr, night porter", [m, H - m - u * 4.4], {
    size: u * 4.2,
    weight: 500,
    font: "body",
    ink: "muted",
  });
};

// ── closing credits ───────────────────────────────────────────────────────────

/** Names that roll past a picture, with room for two more films. */
export const credits: Film = (r) => {
  const { W, H, u, comp } = r;
  const tall = H > W;
  const pic = tall ? { x: 0, y: 0, w: W, h: H * 0.42 } : { x: 0, y: 0, w: W * 0.5, h: H };
  const list: [string, string][] = [
    ["Written by", "Bente Aho"],
    ["Camera", "Rui Castelo"],
    ["Sound", "Mo Lindqvist"],
    ["Cut", "Hana Weiss"],
    ["Boat", "Uncle Per"],
    ["Rain", "Nobody asked for it"],
    ["Coffee", "Kiosk at the lock"],
    ["Thanks", "Everybody who waited"],
  ];
  const x = tall ? W * 0.1 : W * 0.57;
  const row = u * 17;
  const total = list.length * row;
  const moving = r.add(
    "null",
    { name: "Roll", in: 0 },
    {},
    {
      position: {
        v: [0, 0],
        keys: [
          { t: 0, v: [0, H] },
          { t: comp.duration, v: [0, (tall ? pic.h : 0) + H * 0.12 - total + row * 1.4] },
        ],
      },
    },
  );
  list.forEach(([what, who], i) => {
    r.add(
      "text",
      { name: what, in: 0 },
      {
        text: what,
        font: { token: "font.body" },
        weight: 500,
        size: { v: u * 4 },
        align: "left",
        fill: { v: { token: "color.muted" } },
      },
      { position: { v: [x, i * row] } },
      { parentId: moving },
    );
    r.add(
      "text",
      { name: who, in: 0 },
      {
        text: who,
        font: { token: "font.display" },
        weight: 500,
        size: { v: u * 6.6 },
        align: "left",
        fill: { v: { token: "color.text" } },
      },
      { position: { v: [x, i * row + u * 7.4] } },
      { parentId: moving },
    );
  });
  if (tall) r.block({ name: "Edge", in: 0 }, "bg", { x: 0, y: 0, w: W, h: pic.h + u * 2 });
  r.picture({ name: "Last shot", in: 0 }, "kayak", pic, { zoom: [1.16, 1] });
};

// ── four seasons ──────────────────────────────────────────────────────────────

/** Four doors open one after another on the same year. */
export const seasons: Film = (r) => {
  const { W, H, u } = r;
  const tall = H > W;
  const four: [PictureKey, string][] = [
    ["lilac", "Lilac"],
    ["melon", "Melon"],
    ["leaves", "Leaves"],
    ["peaks", "Snow"],
  ];
  const n = four.length;
  four.forEach(([key, word], i) => {
    const t = 0.2 + i * 0.35;
    const b = tall
      ? { x: 0, y: (H / n) * i, w: W, h: H / n + 1 }
      : { x: (W / n) * i, y: 0, w: W / n + 1, h: H };
    r.picture({ name: word, in: t, out: 5, move: "wipe" }, key, b, { zoom: [1.2, 1.05] });
    const size = u * 7;
    r.block({ name: `${word}, card`, in: t + 0.6, out: 5, move: "wipe" }, "bg", {
      x: b.x,
      y: b.y + b.h - u * 13,
      w: u * 27,
      h: u * 13,
    });
    r.line(
      { name: `${word}, name`, in: t + 0.7, out: 5 },
      word,
      [b.x + u * 4, b.y + b.h - u * 3.4 - size],
      { size, ink: "text", weight: 600 },
    );
  });
  four.forEach(([key, word], i) => {
    const t = 5 + i * 1.1;
    r.picture({ name: `${word}, whole`, in: t, out: i === n - 1 ? 9.6 : t + 1.1 }, key, sheet(r), {
      zoom: [1, 1.08],
    });
  });
  r.block({ name: "Ground", in: 9.4, move: "wipe" }, "accent", sheet(r));
  const lines = tall ? ["One", "garden,", "all year"] : ["One garden,", "all year"];
  const size = r.most(lines, W * 0.84, u * 24, 600, -0.03);
  r.letters({ name: "End", in: 9.8 }, lines.join("\n"), [W * 0.08, (H - size * lines.length) / 2], {
    size,
    ink: "onAccent",
    weight: 600,
    unit: "word",
    over: 0.9,
    tracking: -0.03,
    leading: 1,
  });
};

// ── explained in one drawing ──────────────────────────────────────────────────

/** Earth, water and a moon that goes round. */
export const tidesFilm: Film = (r) => {
  const { W, H, u, comp } = r;
  const tall = H > W;
  const c: Vec2 = tall ? [W / 2, H * 0.44] : [W * 0.66, H / 2];
  const e = Math.min(W * (tall ? 0.24 : 0.15), H * 0.2);
  const day = comp.duration;
  const turn = {
    v: 0,
    keys: [
      { t: 1.6, v: 0, out: [0.3, 0] as [number, number] },
      { t: day, v: 360, in: [0.7, 1] as [number, number] },
    ],
  };
  r.add(
    "shape",
    { name: "Path of the moon", in: 0.6 },
    {
      shape: "ellipse",
      size: { v: [e * 3.7, e * 3.7] },
      fill: null,
      stroke: { v: { token: "color.border" } },
      strokeWidth: { v: u * 0.4 },
      dash: { length: { v: u * 1.4 }, gap: { v: u * 1.6 }, offset: { v: 0 } },
    },
    { position: { v: c } },
  );
  r.add(
    "shape",
    { name: "Water", in: 0.9 },
    {
      shape: "ellipse",
      size: {
        v: [e * 2.9, e * 2.25],
        keys: [
          { t: 0.9, v: [e * 2, e * 2], out: [0.3, 0] },
          { t: 1.7, v: [e * 2.9, e * 2.25], in: [0.3, 1] },
        ],
      },
      fill: { v: { token: "color.accent" } },
    },
    { position: { v: c }, rotation: turn, opacity: { v: 0.4 } },
  );
  r.add(
    "shape",
    { name: "Earth", in: 0 },
    { shape: "ellipse", size: { v: [e * 2, e * 2] }, fill: { v: { token: "color.accent" } } },
    { position: { v: c }, scale: settle(0, [0.2, 0.2], 0.6, [1, 1]) },
  );
  const land = drawn("Land", 200, 200, [
    {
      d: "M40 60C60 30 110 24 126 50C140 78 100 84 112 112C104 140 64 136 50 112C30 102 26 76 40 60ZM132 112C156 100 178 116 172 140C160 170 136 178 126 158C116 138 118 122 132 112Z",
      fill: "surface",
    },
  ]);
  r.art({ name: "Land", in: 0.2, move: "fade" }, land, {
    x: c[0] - e,
    y: c[1] - e,
    w: e * 2,
    h: e * 2,
  });
  const arm = r.add(
    "null",
    { name: "Arm of the moon", in: 0.6 },
    {},
    { position: { v: c }, rotation: turn },
  );
  r.add(
    "shape",
    { name: "Moon", in: 0.6 },
    { shape: "ellipse", size: { v: [e * 0.5, e * 0.5] }, fill: { v: { token: "color.pop" } } },
    { position: { v: [e * 1.85, 0] }, scale: settle(0.6, [0.1, 0.1], 1.1, [1, 1]) },
    { parentId: arm },
  );
  const said: [number, number, string][] = [
    [0.2, 3.4, "The moon\npulls."],
    [3.5, 6.7, "The water\nfollows."],
    [6.8, 10, "Twice a day\nit is here."],
  ];
  const size = r.most(
    said.flatMap(([, , t]) => t.split("\n")),
    tall ? W * 0.84 : W * 0.38,
    u * 15,
    700,
    -0.035,
  );
  for (const [from, to, words] of said)
    r.letters(
      { name: words.replace("\n", " "), in: from, out: to },
      words,
      tall ? [W * 0.08, H * 0.74] : [W * 0.07, H / 2 - size * 1.05],
      { size, weight: 700, unit: "word", over: 0.8, tracking: -0.035, leading: 1.02 },
    );
};
