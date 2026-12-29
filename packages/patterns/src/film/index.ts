/** Ready-made films: ordinary compositions whose pictures wait to be replaced by footage. */

import type { RuneDocument } from "@rune/document";
import { contrastRatio } from "@rune/presets";
import { type Art, avatar, type Ink, sunWaves } from "../art.ts";
import { getEntry } from "../catalog.ts";
import { petalMark } from "../graphic/brand.ts";
import { mountains, quay } from "../scenery.ts";
import { type LookOptions, resolveTheme } from "../theme.ts";
import { cradle, theatre } from "./desk.ts";
import {
  breathe,
  counter,
  eclipse,
  oneLine,
  owlWink,
  turningTiles,
  unfold,
  weather,
  yearWave,
} from "./moves.ts";
import { type FilmSettings, Reel, settle, steady } from "./reel.ts";
import { balance, dominoes, landing, orrery, rosette, town } from "./scenes.ts";
import { floating, goldTitle, jarStage } from "./shelf.ts";
import {
  audiogram,
  closeUp,
  credits,
  documentary,
  oneChart,
  opener,
  postcards,
  seasons,
  supper,
  tidesFilm,
} from "./stories.ts";

export { type FilmSettings, filmDocument } from "./reel.ts";

type Film = (r: Reel) => void;

/** The first ink that can be read on `on`. */
function readable(r: Reel, on: Ink): Ink {
  const { colors } = r.theme;
  const order: Ink[] = ["onAccent", "bg", "text"];
  return order.reduce((best, ink) =>
    contrastRatio(colors[ink], colors[on]) > contrastRatio(colors[best], colors[on]) ? ink : best,
  );
}

/** A name on a card near the lower edge, inside the area every screen shows. */
function lowerThird(r: Reel, from: number, to: number, name: string, role: string): void {
  const { W, H, u } = r;
  const x = W * 0.07;
  const h = u * 15;
  const y = H - H * 0.1 - h;
  const size = u * 5.2;
  const w = Math.min(W * 0.8, Math.max(name.length * size * 0.62, role.length * u * 1.9) + u * 8);
  r.block({ name: "Card", in: from, out: to, move: "wipe" }, "surface", { x, y, w, h }, u);
  r.block(
    { name: "Edge", in: from, out: to, move: "wipe" },
    "accent",
    { x, y, w: u * 1.2, h },
    u * 0.6,
  );
  r.line({ name: "Name", in: from + 0.2, out: to }, name, [x + u * 4, y + u * 2.8], { size });
  r.line({ name: "Role", in: from + 0.3, out: to }, role, [x + u * 4, y + u * 9], {
    size: u * 3.2,
    ink: "muted",
    weight: 500,
    font: "body",
  });
}

const travel: Film = (r) => {
  const { W, H, u } = r;
  const full = { x: 0, y: 0, w: W, h: H };
  const on = readable(r, "accent");
  r.block({ name: "Sky", in: 0, out: 4 }, "bg", full);
  r.art({ name: "Shot 1", in: 0, out: 4, move: "push" }, mountains(W, H), full);
  const title = "North by bus";
  const size = r.fit(title, W * 0.8, u * 13);
  r.line({ name: "Title", in: 0.4, out: 4 }, title, [W * 0.07, H * 0.07], { size });
  r.line(
    { name: "Subtitle", in: 0.7, out: 4 },
    "Four days, no plan",
    [W * 0.07, H * 0.07 + size * 1.2],
    { size: u * 5, weight: 500, font: "body" },
  );
  r.block({ name: "Sea sky", in: 4, out: 8 }, "bg", full);
  r.art({ name: "Shot 2", in: 4, out: 8, move: "push" }, sunWaves(W, H), full);
  lowerThird(r, 4.5, 7.8, "Day two", "The first ferry to Aros");
  r.art({ name: "Shot 3", in: 8, out: 10, move: "push" }, quay(W, H), full);
  r.block({ name: "End card", in: 10, move: "wipe" }, "accent", full);
  const next = "Next: the islands";
  const last = r.fit(next, W * 0.8, u * 11);
  r.line({ name: "Next", in: 10.4 }, next, [W / 2, H / 2 - last * 0.6], {
    size: last,
    ink: on,
    centre: true,
  });
};

const talk: Film = (r) => {
  const { W, H, u, comp } = r;
  const tall = H > W;
  const face = Math.min(W * 0.7, H * (tall ? 0.46 : 0.66));
  const by = H * 0.07;
  r.block({ name: "Wall", in: 0 }, "surface", { x: 0, y: 0, w: W, h: H });
  const portrait = avatar(1);
  r.art({ name: "Speaker", in: 0, move: "push" }, portrait, {
    x: (W - face) / 2,
    y: by,
    w: face,
    h: (face * portrait.height) / portrait.width,
  });
  lowerThird(r, 0.6, 4, "Imani Osei", "Runs the ceramics studio");
  const said: [number, number, string][] = [
    [4.2, 6, "I never throw a pot away."],
    [6, 8, "I break it, and it goes back"],
    [8, 9.8, "into the next one."],
  ];
  const size = r.fit(said[1]?.[2] ?? "", W * 0.78, u * 6.4);
  for (const [from, to, words] of said) {
    const w = words.length * size * 0.56 + size * 1.6;
    r.block(
      { name: "Caption card", in: from, out: to },
      "text",
      { x: (W - w) / 2, y: H * 0.8, w, h: size * 1.8 },
      size * 0.4,
    );
    r.line(
      { name: "Caption", in: from, out: to, move: "cut" },
      words,
      [W / 2, H * 0.8 + size * 0.5],
      {
        size,
        ink: "bg",
        weight: 600,
        font: "body",
        centre: true,
      },
    );
  }
  const bar = u * 1.2;
  r.add(
    "shape",
    { name: "Progress", in: 0 },
    { size: { v: [W, bar] }, fill: { v: { token: "color.accent" } } },
    {
      anchor: { v: [-W / 2, 0] },
      position: { v: [0, H - bar / 2] },
      scale: steady(0, [0.001, 1], comp.duration, [1, 1]),
    },
  );
};

const reveal: Film = (r) => {
  const { W, H, u } = r;
  const size = u * 34;
  const top = H / 2 - size * 0.78;
  const mark = petalMark();
  mark.parts.forEach((part, i) => {
    const piece: Art = { ...mark, name: `Mark ${i + 1}`, parts: [part] };
    r.art({ name: piece.name, in: 0.1 + i * 0.14, move: "grow" }, piece, {
      x: (W - size) / 2,
      y: top,
      w: size,
      h: size,
    });
  });
  const letters = r.fit("Sorrelby", W * 0.6, u * 16);
  r.line({ name: "Name", in: 0.95 }, "Sorrelby", [W / 2, top + size + u * 6], {
    size: letters,
    centre: true,
  });
  r.block(
    { name: "Line", in: 1.4, move: "wipe" },
    "accent",
    { x: W / 2 - u * 12, y: top + size + u * 9 + letters, w: u * 24, h: u * 0.9 },
    u * 0.4,
  );
};

const words: Film = (r) => {
  const { W, H, u, comp } = r;
  const said: [string, Ink][] = [
    ["Make", "bg"],
    ["less.", "accent"],
    ["Make it", "text"],
    ["by hand.", "pop"],
    ["Make it", "accent"],
    ["last.", "bg"],
  ];
  const each = comp.duration / said.length;
  said.forEach(([word, ground], i) => {
    const from = i * each;
    const to = i === said.length - 1 ? undefined : (i + 1) * each;
    const until = to === undefined ? {} : { out: to };
    r.block({ name: `Ground ${i + 1}`, in: from, ...until, move: i ? "wipe" : "cut" }, ground, {
      x: 0,
      y: 0,
      w: W,
      h: H,
    });
    const size = r.fit(word, W * 0.84, u * 46);
    const ink = readable(r, ground);
    r.line(
      { name: word, in: from + 0.1, ...until, move: i % 2 ? "grow" : "up" },
      word,
      [W / 2, H / 2 - size * 0.45],
      { size, ink, centre: true },
    );
  });
};

const countdown: Film = (r) => {
  const { W, H, u } = r;
  const d = u * 66;
  ["3", "2", "1"].forEach((n, i) => {
    r.add(
      "shape",
      { name: `Ring ${n}`, in: i, out: i + 1 },
      {
        shape: "ellipse",
        size: { v: [d, d] },
        fill: null,
        stroke: { v: { token: "color.accent" } },
        strokeWidth: { v: Math.round(u * 3) },
        strokeCap: "round",
        trim: { start: { v: 0 }, end: steady(i, 1, i + 1, 0), offset: { v: 0 } },
      },
      { rotation: { v: -90 } },
    );
    const size = u * 44;
    r.line({ name: n, in: i, out: i + 1, move: "grow" }, n, [W / 2, H / 2 - size * 0.45], {
      size,
      centre: true,
    });
  });
  r.add(
    "shape",
    { name: "Burst", in: 3 },
    { shape: "ellipse", size: { v: [100, 100] }, fill: { v: { token: "color.accent" } } },
    { scale: settle(3, [0.01, 0.01], 3.7, [Math.hypot(W, H) / 100, Math.hypot(W, H) / 100]) },
  );
  const size = r.fit("Go!", W * 0.7, u * 50);
  r.line({ name: "Go", in: 3.1, move: "grow" }, "Go!", [W / 2, H / 2 - size * 0.45], {
    size,
    ink: readable(r, "accent"),
    centre: true,
  });
};

export const FILMS: Readonly<Record<string, Film>> = {
  "film-travel": travel,
  "film-talk": talk,
  "film-supper": supper,
  "film-postcards": postcards,
  "film-chart": oneChart,
  "film-opener": opener,
  "film-closeup": closeUp,
  "film-documentary": documentary,
  "film-audiogram": audiogram,
  "film-credits": credits,
  "film-seasons": seasons,
  "film-tides": tidesFilm,
  "film-logo": reveal,
  "film-one-line": oneLine,
  "film-breathe": breathe,
  "film-year-wave": yearWave,
  "film-tiles": turningTiles,
  "film-eclipse": eclipse,
  "film-unfold": unfold,
  "film-counter": counter,
  "film-owl": owlWink,
  "film-weather": weather,
  "film-words": words,
  "film-3d-title": goldTitle,
  "film-3d-product": jarStage,
  "film-3d-shapes": floating,
  "film-3d-cradle": cradle,
  "film-3d-theatre": theatre,
  "film-3d-town": town,
  "film-3d-mobile": balance,
  "film-3d-dominoes": dominoes,
  "film-3d-letters": landing,
  "film-3d-orrery": orrery,
  "film-3d-rosette": rosette,
  "film-countdown": countdown,
};

export function createFilm(
  id: string,
  options: LookOptions & Omit<FilmSettings, "seconds">,
): RuneDocument {
  const entry = getEntry(id);
  const film = FILMS[id];
  if (!entry?.seconds || !film) throw new Error(`Unknown film "${id}"`);
  const reel = new Reel(resolveTheme(entry.look, options), { ...options, seconds: entry.seconds });
  film(reel);
  return reel.document();
}
