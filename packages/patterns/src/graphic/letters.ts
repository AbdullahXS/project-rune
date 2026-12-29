/** Emails, second shelf: each for one kind of message, from a parcel on its way to a letter. */
import type { Art, Ink, Part } from "../art.ts";
import type { PictureKey } from "../pictures.ts";
import { padding, token } from "../scene.ts";
import { barcode } from "./brand.ts";
import { type Design, WHITE } from "./kit.ts";
import { edge, mail } from "./letter-kit.ts";

export const harvest: Design = {
  email: (g) => {
    const { s } = g;
    const m = mail(g);
    const { n } = m;
    const row = (what: string, where: string, much: string) =>
      s.row(
        what,
        n(12),
        [
          g.text(what, { size: n(19), font: "display", weight: 400, style: { flexGrow: 1 } }),
          g.text(where, { size: n(13), ink: "muted", align: "right" }),
          g.text(much, {
            size: n(14),
            font: "mono",
            align: "right",
            nowrap: true,
            style: { width: n(62) },
          }),
        ],
        { alignItems: "baseline", paddingTop: n(9), paddingBottom: n(9), ...edge("border") },
      );
    return [
      m.page([
        g.cover(
          "kale",
          { x: 0, y: 0, w: g.W, h: n(520) },
          [
            s.row(
              "Sender",
              n(10),
              [
                g.text("Hollow Lane Farm", {
                  size: n(17),
                  font: "display",
                  weight: 600,
                  style: { color: WHITE, flexGrow: 1 },
                }),
                g.text("Box 31", { size: n(14), font: "mono", style: { color: WHITE } }),
              ],
              { alignSelf: "stretch" },
            ),
            g.title("Kale, and nine other reasons to cook on Wednesday", {
              size: n(m.phone ? 38 : 50),
              weight: 300,
              lh: 1.04,
              ls: -0.02,
              style: { color: WHITE },
            }),
          ],
          {
            shade: [
              ["#0B140Dcc", 0],
              ["#0B140D33", 38],
              ["#0B140Df0", 100],
            ],
            justify: "space-between",
            pad: m.side,
            style: { ...m.flow, flexGrow: 1, flexShrink: 1, height: "auto", minHeight: n(300) },
          },
        ),
        m.part(
          "This week",
          0,
          [
            g.text(
              "Frost came on Sunday night, which is what kale has been waiting for. Everything below was pulled on Tuesday.",
              { size: n(16), lh: 1.5, style: { paddingBottom: n(20) } },
            ),
            row("Curly kale", "Top field", "400 g"),
            row("Celeriac", "Behind the barn", "1 pc"),
            row("Leeks", "Top field", "600 g"),
            row("Purple carrots", "River strip", "750 g"),
            row("Pears, for the bowl", "Old orchard", "5 pc"),
          ],
          { paddingTop: n(30), paddingBottom: n(24) },
        ),
        m.part(
          "Pick up",
          16,
          [
            g.text("Wednesday, 4 to 7, at the gate on Mill Road", {
              size: n(24),
              font: "display",
              weight: 400,
              lh: 1.15,
              ink: "onAccent",
            }),
            s.row("Actions", n(20), [
              s.button("Swap something", {
                fill: "onAccent",
                ink: "accent",
                height: n(46),
                size: n(15),
                padX: n(22),
                radius: 4,
              }),
              g.text("Skip this week", {
                size: n(15),
                weight: 600,
                ink: "onAccent",
                style: { textDecoration: "underline" },
              }),
            ]),
          ],
          { paddingTop: n(28), paddingBottom: n(30), backgroundColor: token("accent") },
        ),
        m.foot("Hollow Lane Farm, 2 Mill Road, Ashwell"),
      ]),
    ];
  },
};

export const shipped: Design = {
  email: (g) => {
    const { s } = g;
    const m = mail(g);
    const { n } = m;
    const stops: [string, string, boolean][] = [
      ["Packed", "Mon", true],
      ["Left us", "Tue", true],
      ["Near you", "Thu", false],
      ["Yours", "Fri", false],
    ];
    const step = (m.inner - 16) / 3;
    const track: Art = {
      name: "Way of the parcel",
      width: m.inner,
      height: 28,
      parts: [
        { d: `M8 14L${m.inner - 8} 14`, stroke: "border", sw: 3 },
        { d: `M8 14L${Math.round(8 + step * 1.45)} 14`, stroke: "accent", sw: 3 },
        ...stops.map(
          ([, , done], i): Part => ({
            oval: [8 + i * step, 14, 7, 7],
            fill: done ? "accent" : "surface",
            stroke: done ? "accent" : "muted",
            sw: 2.5,
          }),
        ),
      ],
    };
    const item = (key: PictureKey, name: string, note: string, price: string) =>
      s.row(
        name,
        n(18),
        [
          m.picture(
            key,
            n(m.phone ? 118 : 176),
            n(m.phone ? 148 : 176),
            key === "jug" ? 70 : 88,
            50,
          ),
          s.col(
            "Words",
            n(4),
            [
              g.text(name, { size: n(20), weight: 600 }),
              g.text(note, { size: n(15), ink: "muted", lh: 1.4 }),
            ],
            { flexGrow: 1 },
          ),
          g.text(price, { size: n(15), font: "mono", nowrap: true }),
        ],
        { paddingTop: n(16), paddingBottom: n(16), ...edge("border"), alignItems: "center" },
      );
    const sum = (what: string, much: string, strong = false) =>
      s.row(what, 0, [
        g.text(what, { size: n(15), weight: strong ? 600 : 400, style: { flexGrow: 1 } }),
        g.text(much, { size: n(15), font: "mono", weight: strong ? 500 : 400 }),
      ]);
    const side = (i: number) => (i === 3 ? "right" : i === 0 ? "left" : "center");
    return [
      m.page([
        m.part(
          "Header",
          0,
          [
            s.row("Sender", 0, [
              g.text("SKARNES", {
                size: n(16),
                weight: 700,
                font: "display",
                ls: 0.18,
                style: { flexGrow: 1 },
              }),
              g.text("Order 20418", { size: n(14), font: "mono", ink: "muted" }),
            ]),
          ],
          { paddingTop: n(26), paddingBottom: n(24) },
        ),
        m.part(
          "News",
          24,
          [
            g.title("Two pieces of stoneware are on a night lorry to you.", {
              size: n(m.phone ? 31 : 44),
              weight: 500,
              lh: 1.14,
              ls: -0.035,
            }),
            s.col("Way", n(8), [
              s.vec(track, m.inner, 28),
              s.row(
                "Stops",
                0,
                stops.map(([where, day, done], i) =>
                  s.col(
                    where,
                    1,
                    [
                      g.text(where, {
                        size: n(13),
                        weight: 600,
                        ink: done ? "text" : "muted",
                        align: side(i),
                      }),
                      g.text(day, { size: n(13), font: "mono", ink: "muted", align: side(i) }),
                    ],
                    { width: Math.floor(m.inner / (i % 3 ? 3 : 6)), alignItems: "stretch" },
                  ),
                ),
              ),
            ]),
            s.button("Follow the parcel", {
              height: n(52),
              size: n(16),
              radius: 0,
              style: { alignSelf: "stretch" },
            }),
          ],
          { paddingTop: n(34), paddingBottom: n(34), backgroundColor: token("surface") },
        ),
        m.part(
          "Order",
          0,
          [
            g.text("In the box", { size: n(14), weight: 600, style: { paddingBottom: n(14) } }),
            item("mug", "Thumb mug", "Ash glaze, 280 ml\nMade by Ines, kiln 7", "€34.00"),
            item("jug", "Low jug", "Harbour blue, 500 ml\nMade by Ole, kiln 7", "€58.00"),
            s.col("Sum", n(7), [sum("Postage", "€0.00"), sum("Paid by card", "€92.00", true)], {
              paddingTop: n(18),
              ...edge("text", "Top", 2),
            }),
          ],
          { paddingTop: n(24), flexGrow: 1, justifyContent: "center" },
        ),
        m.part(
          "Address",
          4,
          [
            g.text("Going to", { size: n(14), weight: 600 }),
            g.text("Noor Adeyemi, Lindenweg 14, 3rd floor\n24103 Kiel", {
              size: n(15),
              ink: "muted",
              lh: 1.5,
            }),
            g.text("Nobody in? It waits at the bakery on the corner for a week.", {
              size: n(15),
              ink: "muted",
              lh: 1.5,
            }),
          ],
          { paddingTop: n(28), paddingBottom: n(12) },
        ),
        m.foot("Skarnes Stoneware, Kaiweg 3, Flensburg"),
      ]),
    ];
  },
};

export const opening: Design = {
  email: (g) => {
    const { s, W } = g;
    const m = mail(g);
    const { n } = m;
    const size = g.fill("Soft bodies", m.inner, { weight: 400, ls: -0.03 });
    const plate = Math.round(W * 1.22);
    const fact = (what: string, how: string) =>
      s.row(
        what,
        n(16),
        [
          g.text(what, { size: n(15), ink: "muted", style: { width: n(96), flexShrink: 0 } }),
          g.text(how, { size: n(15), weight: 500, lh: 1.45 }),
        ],
        { alignItems: "flex-start", paddingTop: n(11), paddingBottom: n(11), ...edge("border") },
      );
    return [
      g.photo(
        "medusae",
        { x: -W * 0.11, y: n(134) + size * 0.6, w: plate, h: plate * 1.36 },
        {
          alt: "Blue jellyfish, drawn by Ernst Haeckel",
          y: 30,
          style: { mixBlendMode: "multiply" },
        },
      ),
      s.box("Fade", {
        ...g.place({ x: 0, y: n(90) + plate * 0.86, w: W, h: g.H }),
        backgroundGradient: {
          type: "linear",
          angle: 180,
          stops: [
            { color: `${s.hex("bg")}00`, at: 0 },
            { color: s.hex("bg"), at: 16 },
          ],
        },
      }),
      m.page([
        m.part(
          "Masthead",
          0,
          [
            s.row("Sender", 0, [
              g.text("Pavilion on the Quay", { size: n(15), weight: 600, style: { flexGrow: 1 } }),
              g.text("You are invited", { size: n(15), ink: g.s.readable("bg", "accent") }),
            ]),
            g.title("Soft bodies", {
              size,
              weight: 400,
              lh: 1.05,
              ls: -0.03,
              nowrap: true,
              style: { paddingTop: n(18) },
            }),
          ],
          { paddingTop: n(26) },
        ),
        s.box("Air", { flexGrow: 1 }),
        m.part(
          "Invitation",
          22,
          [
            g.text(
              "Forty plates of jellyfish, sea lilies and other animals without bones, and what eleven artists living today made of them.",
              { size: n(m.phone ? 22 : 26), font: "display", lh: 1.22 },
            ),
            s.col("Facts", 0, [
              fact("Opening", "Thursday 12 March, from 18:00"),
              fact("First words", "19:00, Mirela Haas, curator"),
              fact("Until", "7 June, closed on Mondays"),
              fact("Where", "Quay 4, tram 2 to Fishmarket"),
            ]),
            s.row("Answer", n(20), [
              s.button("I will come", { height: n(50), size: n(16), padX: n(28), radius: 9999 }),
              m.under("Bringing somebody"),
            ]),
          ],
          { paddingBottom: n(8) },
        ),
        m.foot("Pavilion on the Quay, Quay 4, 9000 Ghent"),
      ]),
    ];
  },
};

export const lanes: Design = {
  email: (g) => {
    const { s, W } = g;
    const m = mail(g);
    const { n } = m;
    const on = "onAccent" as const;
    const pool = Math.round(g.H * (m.phone ? 0.34 : 0.41));
    const lane = W / 4;
    const rope = (i: number): Part[] =>
      Array.from({ length: Math.ceil(pool / 26) }, (_, k) => ({
        rect: [i * lane - 5, k * 26 + 2, 10, 20, 5] as [number, number, number, number, number],
        fill: ((k + i) % 6 < 3 ? "pop" : on) as Ink,
      }));
    const water: Art = {
      name: "Lanes from above",
      width: W,
      height: pool,
      parts: [
        ...[0, 1, 2, 3].flatMap((i): Part[] => [
          {
            rect: [i * lane + lane / 2 - 8, pool * 0.1, 16, pool * 0.8],
            fill: "text",
            opacity: 0.35,
          },
          {
            rect: [i * lane + lane / 2 - 26, pool * 0.1, 52, 14],
            fill: "text",
            opacity: 0.35,
          },
        ]),
        ...[1, 2, 3].flatMap(rope),
        ...Array.from(
          { length: 26 },
          (_, i): Part => ({
            d: `M${(i * 97) % W} ${(i * 61 + 20) % pool}q14 -8 28 0t28 0`,
            stroke: on,
            sw: 2.5,
            opacity: 0.55,
          }),
        ),
      ],
    };
    const step = (no: string, title: string, body: string) =>
      s.row(
        title,
        n(22),
        [
          g.text(no, {
            size: n(m.phone ? 76 : 96),
            font: "display",
            weight: 900,
            lh: 0.8,
            ink: g.s.readable("bg", "accent", 3),
            align: "center",
            style: { width: n(m.phone ? 56 : 72), flexShrink: 0 },
          }),
          s.col("Words", n(5), [
            g.text(title, { size: n(21), weight: 600 }),
            g.text(body, { size: n(16), ink: "muted", lh: 1.5 }),
          ]),
        ],
        { alignItems: "center" },
      );
    return [
      m.page([
        s.box(
          "Pool",
          {
            position: "relative",
            width: W,
            height: pool,
            flexShrink: 0,
            overflow: "hidden",
            backgroundColor: token("accent"),
          },
          [g.art(water, { x: 0, y: 0, w: W, h: pool })],
        ),
        m.part(
          "Welcome",
          14,
          [
            g.title("You’re in. The water is 24 degrees.", {
              size: n(m.phone ? 38 : 56),
              weight: 900,
              lh: 1,
              ls: -0.045,
            }),
            g.text("Thank you for joining Lido 29, Samira. Three things, then swim.", {
              size: n(17),
              lh: 1.5,
              ink: "muted",
            }),
          ],
          { paddingTop: n(34), paddingBottom: n(10) },
        ),
        m.part(
          "Steps",
          m.phone ? 24 : 34,
          [
            step("1", "Show this email at the desk", "You get a wristband that opens your locker."),
            step(
              "2",
              "Pick your lane",
              "Slow is by the wall, fast is in the middle. Nobody checks.",
            ),
            step("3", "Come early once", "At six the steam still lies on the pool."),
          ],
          { flexGrow: 1, justifyContent: "center", paddingTop: n(12), paddingBottom: n(12) },
        ),
        m.part("Action", 0, [
          s.button("See today’s lanes", {
            height: n(56),
            size: n(17),
            weight: 600,
            radius: 9999,
            fill: "text",
            ink: "bg",
            style: { alignSelf: "stretch" },
          }),
        ]),
        m.foot("Lido 29, Parkring 29, open every day of the year"),
      ]),
    ];
  },
};

export const seat: Design = {
  email: (g) => {
    const { s, H } = g;
    const m = mail(g);
    const { n } = m;
    const w = m.inner;
    const top = n(m.phone ? 176 : 190);
    const h = Math.min(H - top - n(170), n(m.phone ? 860 : 1040));
    const tear = Math.round(h * 0.72);
    const r = n(16);
    // Paper with two bites where it is torn.
    const paper: Art = {
      name: "Ticket",
      width: w,
      height: h,
      parts: [
        {
          d: `M0 0L${w} 0L${w} ${tear - r}A${r} ${r} 0 0 0 ${w} ${tear + r}L${w} ${h}L0 ${h}L0 ${tear + r}A${r} ${r} 0 0 0 0 ${tear - r}Z`,
          fill: "accent",
        },
        ...Array.from(
          { length: Math.floor((w - r * 4) / 14) },
          (_, i): Part => ({ rect: [r * 2 + i * 14, tear - 1, 7, 2], fill: "onAccent" }),
        ),
      ],
    };
    const on = "onAccent" as const;
    const cell = (what: string, value: string, wide = 1) =>
      s.col(
        what,
        n(2),
        [
          g.text(what, { size: n(14), ink: on }),
          g.text(value, {
            size: n(m.phone ? 24 : 32),
            font: "display",
            weight: 800,
            ink: on,
            lh: 1.1,
          }),
        ],
        { gridColumnSpan: wide },
      );
    const inside = w - n(56);
    const day = g.fill("21", inside * 0.63, { weight: 900, ls: -0.06 });
    const beside = n(m.phone ? 16 : 21);
    const bars = barcode(190, 60);
    return [
      m.page([
        m.part(
          "Words",
          10,
          [
            g.text("Theater am Kranufer", {
              size: n(15),
              weight: 600,
              ink: g.s.readable("bg", "accent"),
            }),
            g.title("Keep this. It lets you in.", {
              size: n(m.phone ? 30 : 40),
              weight: 800,
              lh: 1.05,
              ls: -0.025,
            }),
          ],
          { paddingTop: n(34) },
        ),
      ]),
      g.art(paper, { x: m.side, y: top, w, h }),
      g.stack(
        { x: m.side, y: top, w, h: tear - r },
        [
          s.row(
            "Date",
            n(m.phone ? 16 : 24),
            [
              g.text("21", {
                size: day,
                font: "display",
                weight: 900,
                lh: 0.78,
                ls: -0.06,
                ink: on,
              }),
              s.col("When", n(3), [
                g.text("Saturday", { size: beside, weight: 700, ink: on }),
                g.text("February", { size: beside, weight: 700, ink: on }),
                g.text("19:30", { size: beside, font: "mono", ink: on }),
              ]),
            ],
            { alignItems: "flex-end" },
          ),
          g.text("The Lighthouse Keeper’s Wife", {
            size: n(m.phone ? 36 : 56),
            font: "display",
            weight: 800,
            lh: 1.02,
            ls: -0.03,
            ink: on,
          }),
          s.grid(
            "Seat",
            4,
            n(10),
            [cell("Door", "B"), cell("Row", "7"), cell("Seats", "12–13", 2)],
            { alignSelf: "stretch" },
          ),
        ],
        {
          justify: "space-between",
          name: "Ticket",
          style: { ...padding(n(30), n(28)), backgroundColor: token("accent") },
        },
      ),
      g.stack(
        { x: m.side, y: top + tear + r, w, h: h - tear - r },
        [
          s.vec(
            { ...bars, parts: bars.parts.map((p) => ({ ...p, fill: on })) },
            inside,
            Math.round((h - tear) * 0.46),
          ),
          s.row(
            "Number",
            0,
            [
              g.text("LK-2102-0712", {
                size: n(14),
                font: "mono",
                ink: on,
                style: { flexGrow: 1 },
              }),
              g.text("Two people", { size: n(14), ink: on }),
            ],
            { alignSelf: "stretch" },
          ),
        ],
        {
          justify: "center",
          gap: n(12),
          name: "Stub",
          style: { ...padding(n(4), n(28)), backgroundColor: token("accent") },
        },
      ),
      g.stack(
        { x: m.side, y: top + h, w, h: H - top - h },
        [
          g.text(
            "The bar opens at 18:30. Latecomers wait for the first storm, twenty minutes after the start.",
            { size: n(15), lh: 1.5 },
          ),
          s.row("Links", n(20), [m.under("Give a seat away", 14), m.under("Add to calendar", 14)]),
        ],
        { justify: "center", gap: n(16), name: "Notes" },
      ),
    ];
  },
};
