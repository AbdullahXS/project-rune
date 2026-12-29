/** Illustrations, second shelf. Each is drawn for the shape of its sheet, short side 1200. */
import { at, dice, type Ink, type Part } from "../art.ts";
import { disc, drawing, f, sheet } from "./drawing-kit.ts";

// ── a house cut open ──────────────────────────────────────────────────────────

/** Rooms are 300 wide and 250 high; the floor is y = 250. */
const ROOMS: Record<string, { wall: Ink; things: Part[] }> = {
  sleep: {
    wall: "text",
    things: [
      { d: "M206 40L262 40L262 104L206 104Z", fill: "accent" },
      { d: "M234 40L234 104M206 72L262 72", stroke: "text", sw: 5 },
      { rect: [30, 168, 200, 52, 10], fill: "pop" },
      { rect: [36, 150, 62, 34, 14], fill: "surface" },
      { oval: [70, 146, 21, 19], fill: "accent" },
      { d: "M48 146C44 118 96 112 92 142C78 130 62 130 48 146Z", fill: "border" },
      { d: "M94 170C130 140 196 146 230 170L230 206L94 206Z", fill: "surface" },
      { d: "M22 130L22 250M238 176L238 250", stroke: "border", sw: 10 },
      { d: "M112 96L128 96L112 114L128 114M136 66L158 66L136 90L158 90", stroke: "surface", sw: 5 },
    ],
  },
  piano: {
    wall: "surface",
    things: [
      { rect: [46, 104, 150, 146, 4], fill: "text" },
      { rect: [38, 172, 166, 16, 3], fill: "text" },
      { rect: [52, 165, 138, 9], fill: "bg" },
      {
        d: "M66 165L66 171M80 165L80 171M94 165L94 171M122 165L122 171M136 165L136 171M164 165L164 171M178 165L178 171",
        stroke: "text",
        sw: 5,
      },
      { rect: [84, 116, 64, 38], fill: "bg" },
      { d: "M92 126L140 126M92 134L140 134M92 142L128 142", stroke: "text", sw: 2.5 },
      { d: "M226 250C222 214 226 190 246 178C268 186 274 214 270 250Z", fill: "accent" },
      { oval: [246, 156, 20, 22], fill: "border" },
      { d: "M226 156C222 124 272 124 268 158C258 140 240 138 226 156Z", fill: "text" },
      { d: "M236 194C216 206 202 190 188 172", stroke: "accent", sw: 13 },
      { oval: [60, 88, 14, 16], fill: "pop" },
      { d: "M60 72C52 48 36 46 28 54M60 72C62 46 78 40 88 46M60 72L60 40", stroke: "muted", sw: 5 },
      { d: "M214 44L280 44L280 96L214 96Z", stroke: "text", sw: 5 },
      { d: "M214 96L240 66L256 82L266 74L280 96Z", fill: "accent" },
    ],
  },
  bath: {
    wall: "accent",
    things: [
      { d: "M0 128L300 128", stroke: "surface", sw: 4, opacity: 0.7 },
      {
        d: "M50 128L50 250M100 128L100 250M150 128L150 250M200 128L200 250M250 128L250 250M0 168L300 168M0 208L300 208",
        stroke: "surface",
        sw: 2,
        opacity: 0.45,
      },
      { oval: [104, 134, 22, 24], fill: "border" },
      {
        d: "M80 132C76 104 100 96 116 104C134 110 132 126 126 134C112 118 94 120 80 132Z",
        fill: "text",
      },
      { d: "M124 160C156 150 170 146 190 116", stroke: "border", sw: 14 },
      {
        d: "M40 156L262 156C262 206 238 232 206 232L96 232C62 232 42 206 40 156Z",
        fill: "surface",
      },
      { rect: [30, 148, 242, 14, 7], fill: "surface" },
      { d: "M90 230L80 250M212 230L222 250", stroke: "text", sw: 9 },
      { oval: [168, 146, 22, 14], fill: "bg" },
      { oval: [146, 142, 15, 13], fill: "bg" },
      { oval: [196, 148, 14, 10], fill: "bg" },
      { d: "M258 148L258 92C258 76 232 76 232 92", stroke: "text", sw: 7 },
      { rect: [34, 30, 74, 56, 28], fill: "surface" },
    ],
  },
  cook: {
    wall: "pop",
    things: [
      { rect: [0, 166, 172, 84], fill: "surface" },
      { rect: [0, 158, 180, 10], fill: "text" },
      { d: "M86 170L86 250", stroke: "text", sw: 3 },
      { rect: [98, 186, 60, 46, 5], fill: "text" },
      { rect: [100, 122, 58, 36, 5], fill: "accent" },
      { d: "M92 130L166 130", stroke: "text", sw: 7 },
      { d: "M118 108C108 94 128 88 118 74M140 108C130 94 150 88 140 74", stroke: "surface", sw: 6 },
      { d: "M10 60L90 60", stroke: "text", sw: 7 },
      { rect: [18, 34, 18, 26, 3], fill: "accent" },
      { rect: [42, 28, 14, 32, 3], fill: "surface" },
      { rect: [62, 38, 20, 22, 3], fill: "text" },
      { d: "M206 250L212 164C214 142 254 142 258 164L264 250Z", fill: "text" },
      { oval: [234, 122, 21, 23], fill: "border" },
      { d: "M212 116C210 88 258 88 256 118C244 104 226 106 212 116Z", fill: "accent" },
      { d: "M218 170C196 176 180 160 160 148", stroke: "text", sw: 13 },
      { d: "M218 176L250 176L254 236L214 236Z", fill: "surface" },
    ],
  },
  read: {
    wall: "border",
    things: [
      { rect: [16, 26, 124, 224], fill: "text" },
      ...[34, 88, 142, 196].flatMap((y, r): Part[] => [
        { rect: [24, y, 108, 46], fill: "bg" },
        ...Array.from(
          { length: 8 },
          (_, i): Part => ({
            rect: [26 + i * 13, y + ((i * 7 + r * 5) % 4) * 4, 11, 46 - ((i * 7 + r * 5) % 4) * 4],
            fill: (["accent", "pop", "text", "muted", "surface"] as Ink[])[(i * 3 + r) % 5] as Ink,
          }),
        ),
      ]),
      {
        d: "M166 250L166 184C166 164 182 156 196 160L196 206L264 206L264 176C278 172 288 182 286 196L286 250Z",
        fill: "accent",
      },
      { d: "M200 206C196 176 204 158 224 158C244 160 250 180 248 206Z", fill: "surface" },
      { oval: [224, 138, 18, 20], fill: "pop" },
      { d: "M206 136C202 110 246 112 242 136C232 124 216 124 206 136Z", fill: "text" },
      { d: "M212 178L236 186L260 174L260 192L236 204L212 196Z", fill: "bg" },
      { d: "M272 160L272 60M250 60L294 60L284 28L260 28Z", stroke: "text", sw: 5, fill: "surface" },
    ],
  },
  cat: {
    wall: "surface",
    things: [
      { rect: [70, 38, 160, 150, 80], fill: "accent" },
      { oval: [186, 88, 18, 18], fill: "bg" },
      { d: "M150 38L150 188M70 116L230 116", stroke: "surface", sw: 6 },
      { rect: [56, 186, 188, 12], fill: "text" },
      {
        d: "M112 188C104 154 114 134 130 128L126 108L140 118L152 118L166 108L162 130C176 142 180 164 174 188Z",
        fill: "text",
      },
      { d: "M174 184C204 184 204 150 192 144", stroke: "text", sw: 10 },
      { d: "M20 250L28 196L52 196L58 250Z", fill: "pop" },
      {
        d: "M40 196C16 176 14 140 22 122C36 140 40 166 40 196C46 170 58 148 72 142C74 166 60 188 40 196Z",
        fill: "muted",
      },
    ],
  },
  cellar: {
    wall: "text",
    things: [
      { oval: [86, 208, 38, 38], stroke: "surface", sw: 7 },
      { oval: [200, 208, 38, 38], stroke: "surface", sw: 7 },
      {
        d: "M86 208L116 148L184 148L200 208M116 148L142 208L86 208M142 208L184 148M184 148L178 126L200 122M110 148L108 138M98 136L122 136",
        stroke: "pop",
        sw: 7,
      },
      { d: "M150 0L150 44", stroke: "surface", sw: 3 },
      { oval: [150, 54, 12, 14], fill: "accent" },
      { rect: [246, 150, 44, 100, 4], fill: "border" },
      { d: "M246 176L290 176M246 224L290 224", stroke: "text", sw: 5 },
    ],
  },
  dance: {
    wall: "accent",
    things: [
      { d: "M0 0L300 0L300 20L0 20Z", fill: "text" },
      { d: "M96 250L118 184L142 184L132 250M196 250L186 184L212 184L226 250", fill: "text" },
      { d: "M104 190L116 128C124 116 142 118 148 130L152 190Z", fill: "surface" },
      { d: "M172 210C174 168 182 128 196 126C214 128 222 172 232 210Z", fill: "pop" },
      { oval: [132, 100, 18, 20], fill: "border" },
      { oval: [194, 104, 18, 20], fill: "border" },
      { d: "M114 98C112 72 154 74 150 98C140 88 126 88 114 98Z", fill: "text" },
      {
        d: "M174 104C168 74 218 74 216 114C222 128 216 140 210 134C212 116 206 100 194 92C188 98 180 102 174 104Z",
        fill: "text",
      },
      {
        d: "M142 142C160 156 172 154 188 140M118 142C92 132 84 110 78 92M208 142C236 138 246 118 252 96",
        stroke: "border",
        sw: 12,
      },
      { rect: [18, 200, 48, 50, 4], fill: "text" },
      { oval: [42, 225, 15, 15], fill: "surface" },
    ],
  },
};

export const houseCut = drawing("House cut open", (w, h) => {
  const floors = h > 1400 ? 4 : 3;
  const k = h > 1400 ? 1.13 : 0.98;
  const rw = 300 * k;
  const rh = 250 * k;
  const x0 = (w - rw * 3 - 40) / 2;
  const ground = h - 120;
  const top = ground - floors * (rh + 14);
  const plan = [
    ["sleep", "cat", "piano"],
    ["bath", "read", "cook"],
    ["dance", "cellar", "sleep"],
    ["cook", "piano", "bath"],
  ];
  // Twelve rooms in a tall sheet: the two that come twice are the ones everybody has.
  const rows =
    floors === 4
      ? [plan[0], plan[1], ["dance", "cat", "read"], ["cellar", "cook", "piano"]]
      : plan.slice(0, 3);
  const last = floors === 3 ? ["dance", "cellar", "read"] : null;
  const grid = rows.map((r, i) => (last && i === 2 ? last : r)) as string[][];
  const tree = (x: number, r: number, tall: number): Part[] => [
    { rect: [x - 9, ground - tall, 18, tall], fill: "text" },
    disc(x, ground - tall, r, "muted"),
    {
      d: `M${x} ${ground - tall + r * 0.7}L${x} ${ground - tall - r * 0.4}M${x} ${ground - tall + r * 0.2}L${x + r * 0.4} ${ground - tall - r * 0.24}M${x} ${ground - tall}L${x - r * 0.4} ${ground - tall - r * 0.4}`,
      stroke: "text",
      sw: 7,
    },
  ];
  const full = rw * 3 + 40;
  return [
    sheet(w, h, "bg"),
    disc(x0 + full * 0.94, top - 40, 78, "pop"),
    ...(x0 > 150
      ? [
          ...tree(x0 * 0.52, Math.min(120, x0 * 0.42), 300),
          ...tree(w - x0 * 0.5, Math.min(100, x0 * 0.4), 210),
        ]
      : []),
    { rect: [0, ground, w, 120], fill: "muted" },
    // chimney, roof
    { rect: [x0 + rw * 2.35, top - 190, 62, 150], fill: "text" },
    {
      d: `M${f(x0 - 34)} ${f(top)}L${f(x0 + full * 0.22)} ${f(top - 130)}L${f(x0 + full * 0.78)} ${f(top - 130)}L${f(x0 + full + 34)} ${f(top)}Z`,
      fill: "accent",
    },
    ...Array.from(
      { length: 4 },
      (_, i): Part => ({
        d: `M${f(x0 + full * 0.22 - i * 46 + 6)} ${f(top - 104 + i * 26)}L${f(x0 + full * 0.78 + i * 46 - 6)} ${f(top - 104 + i * 26)}`,
        stroke: "text",
        sw: 4,
        opacity: 0.35,
      }),
    ),
    { rect: [x0, top, full, ground - top], fill: "text" },
    ...grid.flatMap((row, r) =>
      row.flatMap((name, c): Part[] => {
        const room = ROOMS[name] as { wall: Ink; things: Part[] };
        const x = x0 + 10 + c * (rw + 10);
        const y = top + 12 + r * (rh + 14);
        return at([{ rect: [0, 0, 300, 250], fill: room.wall }, ...room.things], x, y, {
          scale: k,
        }).concat(
          room.wall === "text"
            ? at([{ d: "M0 250L300 250", stroke: "muted", sw: 3 }], x, y, { scale: k })
            : [],
        );
      }),
    ),
  ];
});

// ── the whale ─────────────────────────────────────────────────────────────────

export const whale = drawing("The whale", (w, h) => {
  const level = h * 0.24;
  const k = Math.min(w / 1500, 1.25) * (w > h ? 1 : 1.12);
  const x = w * 0.5;
  const y = level + (h - level) * 0.5;
  const wave = (yy: number, a: number, s: number) => {
    let d = `M-20 ${f(yy)}`;
    for (let i = 0; i * s < w + 40; i++) d += `q${s / 4} ${-a} ${s / 2} 0t${s / 2} 0`;
    return `${d}L${w + 60} ${h}L-20 ${h}Z`;
  };
  const roll = dice(5);
  return [
    sheet(w, h, "surface"),
    disc(w * 0.76, level * 0.62, 66, "pop"),
    { d: wave(level, 9, 120), fill: "accent" },
    { d: wave(level + (h - level) * 0.3, 16, 260), fill: "text", opacity: 0.28 },
    { d: wave(level + (h - level) * 0.6, 20, 340), fill: "text", opacity: 0.34 },
    { d: wave(level + (h - level) * 0.86, 14, 300), fill: "text", opacity: 0.5 },
    // whale
    ...at(
      [
        {
          d: "M-560 20C-540 -120 -380 -176 -200 -168C40 -158 220 -86 380 -10C430 14 470 6 500 -30C520 -70 560 -110 624 -126C616 -76 586 -34 552 -12C590 -14 632 4 658 44C600 56 540 44 500 26C440 70 380 84 300 96C100 160 -120 196 -300 172C-470 150 -566 110 -560 20Z",
          fill: "text",
        },
        {
          d: "M-556 44C-420 84 -240 92 -60 66C-100 130 -220 176 -330 168C-470 152 -554 118 -556 44Z",
          fill: "surface",
        },
        {
          d: "M-520 80C-400 118 -260 126 -130 104M-496 106C-390 140 -280 148 -170 132M-460 132C-380 158 -300 164 -220 154",
          stroke: "text",
          sw: 6,
        },
        { oval: [-392, 4, 13, 13], fill: "surface" },
        { d: "M-424 -14C-406 -28 -380 -28 -364 -14", stroke: "surface", sw: 5 },
        { d: "M-150 96C-120 190 -40 262 40 280C44 220 0 130 -50 82Z", fill: "text" },
        { d: "M-138 120C-108 190 -50 238 6 256", stroke: "muted", sw: 6 },
        { d: "M130 -118C160 -160 200 -170 230 -162C222 -134 214 -110 206 -92Z", fill: "text" },
        ...[
          [-300, -110],
          [-240, -130],
          [-180, -112],
          [-120, -132],
          [-330, -80],
          [0, -110],
          [60, -86],
        ].map(([a, b]): Part => disc(a as number, b as number, 7, "muted")),
      ],
      x,
      y,
      { scale: k, rotate: -6 },
    ),
    // boat
    ...at(
      [
        { d: "M-58 0L58 0C50 26 34 36 0 36C-34 36 -50 26 -58 0Z", fill: "pop" },
        { d: "M0 0L0 -104", stroke: "text", sw: 5 },
        { d: "M6 -100L54 -20L6 -14Z", fill: "bg" },
        { d: "M-6 -84L-36 -18L-6 -14Z", fill: "bg" },
        { oval: [-26, -10, 8, 9], fill: "text" },
      ],
      w * 0.3,
      level - 14,
      { rotate: -3 },
    ),
    // small fry
    ...Array.from({ length: 16 }, () => {
      const px = roll(w * 0.06, w * 0.94);
      const py = roll(h * 0.84, h * 0.96);
      return at(
        [{ d: "M-14 0C-6 -8 8 -7 14 0L24 -8L24 8L14 0C8 7 -6 8 -14 0Z", fill: "accent" }],
        px,
        py,
        { scale: roll(0.7, 1.2) },
      );
    }).flat(),
    ...Array.from(
      { length: 9 },
      (_, i): Part => ({
        oval: [x - 520 * k + i * 13, y - 230 * k - i * 21, 6 + (i % 3) * 5, 6 + (i % 3) * 5],
        stroke: "surface",
        sw: 4,
      }),
    ).filter((p) => "oval" in p && p.oval[1] > level + 20),
  ];
});

// ── cats on a wall ────────────────────────────────────────────────────────────

/** A sitting cat seen from behind or in front, 220 wide, standing on y = 0. */
function cat(coat: Ink, second: Ink, kind: number): Part[] {
  const eye: Ink = coat === "text" ? "pop" : "text";
  const tails = [
    "M66 -20C130 -14 150 40 118 110C108 134 84 126 92 106",
    "M-66 -20C-120 -10 -132 60 -100 120",
    "M66 -24C136 -30 150 -110 116 -150",
    "M60 -14C110 -2 104 90 60 128C40 144 24 128 40 114",
  ];
  const marks: Part[] = [
    // tabby
    {
      d: "M-14 -300L-10 -270M0 -304L0 -272M14 -300L10 -270M-74 -110C-60 -104 -48 -102 -36 -104M-70 -74C-56 -68 -44 -66 -32 -68M74 -110C60 -104 48 -102 36 -104M70 -74C56 -68 44 -66 32 -68",
      stroke: second,
      sw: 10,
    },
    // bib
    {
      d: "M-30 -190C-20 -176 20 -176 30 -190C44 -140 40 -70 24 -30C8 -20 -8 -20 -24 -30C-40 -70 -44 -140 -30 -190Z",
      fill: second,
    },
    // patches
    { d: "M6 -302C40 -306 64 -278 60 -244C40 -236 16 -250 6 -302Z", fill: second },
    { d: "M-80 -90C-70 -140 -44 -156 -20 -140C-16 -100 -40 -60 -78 -56Z", fill: second },
  ];
  return [
    { d: tails[kind % 4] as string, stroke: coat, sw: 24 },
    { d: "M-84 0C-98 -90 -70 -170 -34 -200L34 -200C70 -170 98 -90 84 0Z", fill: coat },
    {
      d: "M-62 -250L-66 -330L-22 -296C-8 -300 8 -300 22 -296L66 -330L62 -250C62 -206 34 -186 0 -186C-34 -186 -62 -206 -62 -250Z",
      fill: coat,
    },
    ...(kind % 3 === 0
      ? [marks[0] as Part]
      : kind % 3 === 1
        ? [marks[1] as Part]
        : [marks[2] as Part, marks[3] as Part]),
    ...(kind % 4 === 2
      ? ([
          {
            d: "M-36 -246C-30 -238 -20 -238 -14 -246M14 -246C20 -238 30 -238 36 -246",
            stroke: eye,
            sw: 5,
          },
        ] as Part[])
      : ([
          { oval: [-25, -248, 11, 13], fill: eye === "text" ? "surface" : "pop" },
          { oval: [25, -248, 11, 13], fill: eye === "text" ? "surface" : "pop" },
          { oval: [-23, -247, 4, 11], fill: coat === "text" ? "bg" : "text" },
          { oval: [27, -247, 4, 11], fill: coat === "text" ? "bg" : "text" },
        ] as Part[])),
    { d: "M-7 -226L7 -226L0 -218Z", fill: "accent" },
    {
      d: "M0 -218L0 -212C-4 -206 -12 -206 -15 -210M0 -212C4 -206 12 -206 15 -210",
      stroke: eye,
      sw: 3.5,
    },
    {
      d: "M-40 -222L-84 -230M-40 -214L-82 -208M40 -222L84 -230M40 -214L82 -208",
      stroke: eye,
      sw: 2.5,
    },
    { d: "M-22 0L-22 -40M22 0L22 -40", stroke: second, sw: 5 },
  ];
}
export const wallCats = drawing("Cats on a wall", (w, h) => {
  const coats: [Ink, Ink][] = [
    ["accent", "text"],
    ["text", "surface"],
    ["surface", "accent"],
    ["muted", "surface"],
    ["pop", "text"],
    ["text", "pop"],
    ["surface", "text"],
  ];
  const count = w > 1900 ? 7 : w > 1400 ? 5 : 4;
  const step = (w - 80) / count;
  const k = Math.min(1.16, step / 262);
  const top = h * (h > w ? 0.62 : 0.68);
  const bh = 74;
  const bricks: Part[] = [];
  for (let r = 0; r * bh < h - top - 34; r++)
    for (let c = -1; c * 176 < w; c++)
      bricks.push({
        rect: [c * 176 + (r % 2 ? 88 : 0) + 4, top + 44 + r * bh, 168, bh - 8, 3],
        fill: (r * 5 + c * 3 + 9) % 8 === 0 ? "pop" : "accent",
        opacity: (r * 5 + c * 3 + 9) % 8 === 0 ? 0.75 : 0.9,
      });
  const moon = Math.min(w, h) * 0.22;
  return [
    sheet(w, h, "bg"),
    disc(w * 0.62, h * (h > w ? 0.24 : 0.34), moon, "surface"),
    disc(w * 0.62 - moon * 0.34, h * (h > w ? 0.24 : 0.34) - moon * 0.2, moon * 0.16, "border"),
    disc(w * 0.62 + moon * 0.36, h * (h > w ? 0.24 : 0.34) + moon * 0.3, moon * 0.1, "border"),
    ...bricks,
    { rect: [-10, top, w + 20, 40, 4], fill: "border" },
    ...Array.from({ length: count }, (_, i) => {
      const [coat, second] = coats[i % coats.length] as [Ink, Ink];
      return at(cat(coat, second, i), 40 + step * (i + 0.5), top + 4, {
        scale: k * (i % 3 === 1 ? 1.08 : i % 3 === 2 ? 0.86 : 1),
        flip: i % 2 === 1,
      });
    }).flat(),
  ];
});

// ── cut paper ─────────────────────────────────────────────────────────────────

/** A leaf with soft lobes, cut in one go of the scissors. */
function frond(lobes: number, reach: number, len: number): string {
  const l: string[] = [`M0 ${len / 2}`];
  const step = len / (lobes + 0.6);
  const wide = (i: number) => reach * Math.sin(((i + 0.9) / (lobes + 0.9)) * Math.PI) ** 0.7;
  for (let i = 0; i < lobes; i++) {
    const y = len / 2 - 20 - i * step;
    const r = wide(i);
    l.push(
      `C${f(-r * 0.4)} ${f(y + step * 0.2)} ${f(-r)} ${f(y + step * 0.1)} ${f(-r)} ${f(y - step * 0.45)}C${f(-r)} ${f(y - step * 0.8)} ${f(-r * 0.4)} ${f(y - step * 0.5)} -13 ${f(y - step * 0.72)}`,
    );
  }
  l.push(
    `C-20 ${f(-len / 2 - 30)} 20 ${f(-len / 2 - 30)} 13 ${f(len / 2 - 20 - (lobes - 1) * step - step * 0.72)}`,
  );
  for (let i = lobes - 1; i >= 0; i--) {
    const y = len / 2 - 20 - i * step;
    const r = wide(i);
    l.push(
      `C${f(r * 0.4)} ${f(y - step * 0.5)} ${f(r)} ${f(y - step * 0.8)} ${f(r)} ${f(y - step * 0.45)}C${f(r)} ${f(y + step * 0.1)} ${f(r * 0.4)} ${f(y + step * 0.2)} ${i ? 13 : 0} ${f(i ? y + step * 0.28 : len / 2)}`,
    );
  }
  return `${l.join("")}Z`;
}
export const cutPaper = drawing("Cut paper", (w, h) => {
  const cols = Math.max(3, Math.round(w / 400));
  const rows = Math.round(h / 400);
  const cw = w / cols;
  const ch = h / rows;
  const grounds: Ink[] = ["bg", "accent", "pop", "surface", "text", "bg", "border"];
  const papers: Ink[] = ["text", "surface", "text", "accent", "pop", "accent", "text"];
  const roll = dice(33);
  const out: Part[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = (r * 3 + c * 2 + (r > 1 ? 1 : 0)) % grounds.length;
      const ground = grounds[i] as Ink;
      const paper = papers[i] as Ink;
      const x = (c + 0.5) * cw;
      const y = (r + 0.5) * ch;
      const s = Math.min(cw, ch) / 400;
      out.push({
        d: `M${f(c * cw + roll(-7, 7))} ${f(r * ch + roll(-7, 7))}L${f((c + 1) * cw + roll(-7, 7))} ${f(r * ch + roll(-7, 7))}L${f((c + 1) * cw + 8)} ${f((r + 1) * ch + 8)}L${f(c * cw - 6)} ${f((r + 1) * ch + 8)}Z`,
        fill: ground,
      });
      const kind = (r * cols + c) % 5;
      if (kind === 0)
        out.push(
          ...at([{ d: frond(5, 120, 330), fill: paper }], x, y, {
            scale: s,
            rotate: roll(-24, 24),
          }),
        );
      else if (kind === 1)
        out.push(
          ...at([{ d: frond(3, 90, 190), fill: paper }], x - 84 * s, y + 30, {
            scale: s,
            rotate: -28,
          }),
          ...at([{ d: frond(4, 84, 250), fill: paper }], x + 76 * s, y - 10, {
            scale: s,
            rotate: 18,
          }),
        );
      else if (kind === 2)
        out.push(
          ...at(
            [
              {
                d: "M-140 40C-150 -70 -60 -80 -40 -20C-24 30 30 20 20 -50C10 -140 130 -160 140 -50C148 40 90 60 70 110C50 160 -30 170 -60 120C-80 90 -136 100 -140 40Z",
                fill: paper,
              },
              disc(74, -56, 32, ground),
            ],
            x,
            y,
            { scale: s },
          ),
        );
      else if (kind === 3)
        out.push(
          ...at(
            Array.from({ length: 8 }, (_, k): Part[] =>
              at(
                [{ d: "M0 -34C30 -70 26 -128 0 -150C-26 -128 -30 -70 0 -34Z", fill: paper }],
                0,
                0,
                { rotate: k * 45 },
              ),
            )
              .flat()
              .map((p) => p),
            0,
            0,
          ).map((p, k) => ({ ...p, at: { x, y, rotate: k * 45 + 10, scaleX: s, scaleY: s } })),
          disc(x, y, 24 * s, paper),
        );
      else
        out.push(
          ...at([{ d: frond(7, 76, 350), fill: paper }], x, y, {
            scale: s,
            rotate: 90 + roll(-14, 14),
          }),
        );
    }
  return out;
});
