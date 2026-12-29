/** Emails, second shelf, second half: pictures, numbers, one product, plants and a plain letter. */
import type { StyleProps } from "@rune/document";
import type { Art, Ink, Part } from "../art.ts";
import type { PictureKey } from "../pictures.ts";
import { token } from "../scene.ts";
import { BLACK, type Design } from "./kit.ts";
import { edge, mail } from "./letter-kit.ts";

export const places: Design = {
  email: (g) => {
    const { s, W } = g;
    const m = mail(g);
    const { n } = m;
    const stop = (
      key: PictureKey,
      time: string,
      name: string,
      body: string,
      wide: number,
      right: boolean,
      tall: number,
    ) =>
      s.box(
        name,
        {
          display: "flex",
          flexDirection: right ? "row-reverse" : "row",
          alignItems: "flex-end",
          gap: n(18),
          alignSelf: "stretch",
          flexGrow: 1,
          height: n(tall),
          minHeight: n(tall),
        },
        [
          m.picture(key, Math.round(W * wide), n(tall), 50, 50, { height: "100%" }),
          s.col(
            "Words",
            n(6),
            [
              g.text(time, { size: n(14), font: "mono", ink: g.s.readable("bg", "accent") }),
              g.text(name, { size: n(m.phone ? 24 : 34), font: "display", weight: 400, lh: 1 }),
              g.text(body, { size: n(14), ink: "muted", lh: 1.45 }),
            ],
            {
              flexGrow: 1,
              flexShrink: 1,
              width: 10,
              [right ? "paddingLeft" : "paddingRight"]: m.side,
            },
          ),
        ],
      );
    const air = () => s.box("Air", { height: n(26), flexShrink: 0 });
    return [
      m.page([
        m.part(
          "Masthead",
          16,
          [
            s.row("Sender", 0, [
              g.text("The Quiet Platform", { size: n(16), weight: 700, style: { flexGrow: 1 } }),
              g.text("May", { size: n(15), ink: "muted" }),
            ]),
            g.title("Slow trains, late lunches", {
              size: n(m.phone ? 56 : 90),
              weight: 400,
              lh: 0.9,
              ls: -0.035,
            }),
          ],
          { paddingTop: n(26), paddingBottom: n(30) },
        ),
        stop(
          "bay",
          "2 h 10",
          "Porthkerris",
          "The line ends on the beach. So does the platform.",
          0.64,
          false,
          240,
        ),
        air(),
        stop(
          "shutters",
          "4 h 35",
          "Vieille Rive",
          "Count the shutters, then sit under them until it cools.",
          0.56,
          true,
          210,
        ),
        air(),
        stop(
          "ridges",
          "6 h 50",
          "Alto Lario",
          "One train a day goes up. Take it, and bring bread.",
          0.68,
          false,
          210,
        ),
        m.part(
          "Action",
          0,
          [
            s.row(
              "Offer",
              n(18),
              [
                g.text("One pass, any seven days in May, €149", {
                  size: n(16),
                  weight: 600,
                  lh: 1.35,
                  style: { flexGrow: 1 },
                }),
                s.button("Get the pass", {
                  height: n(48),
                  size: n(15),
                  padX: n(22),
                  radius: 9999,
                  style: { flexShrink: 0 },
                }),
              ],
              { paddingTop: n(18), ...edge("text", "Top", 2) },
            ),
          ],
          { paddingTop: n(34) },
        ),
        m.foot("The Quiet Platform, a monthly letter about small stations"),
      ]),
    ];
  },
};

export const meter: Design = {
  email: (g) => {
    const { s } = g;
    const m = mail(g);
    const { n } = m;
    const months = [310, 286, 262, 214, 176, 149, 138, 144, 168, 221, 258, 212];
    const h = n(m.phone ? 280 : 330);
    const gap = 6;
    const bw = (m.inner - gap * 11) / 12;
    const chart: Art = {
      name: "Twelve months",
      width: m.inner,
      height: h,
      parts: months.map((v, i): Part => {
        const y = Math.round((v / 310) * h);
        return { rect: [i * (bw + gap), h - y, bw, y], fill: i === 11 ? "pop" : "text" };
      }),
    };
    const size = g.fill("212", m.inner * 0.98, { weight: 800, ls: -0.07 });
    const fact = (value: string, label: string) =>
      s.col(
        label,
        n(4),
        [
          g.text(value, { size: n(m.phone ? 24 : 32), font: "display", weight: 700, lh: 1 }),
          g.text(label, { size: n(14), lh: 1.4 }),
        ],
        { flexGrow: 1, width: n(100), paddingTop: n(14), ...edge("text", "Top", 2) },
      );
    return [
      m.page([
        m.part(
          "Header",
          0,
          [
            s.row("Sender", 0, [
              g.text("Weir Street Energy", { size: n(16), weight: 600, style: { flexGrow: 1 } }),
              g.text("December", { size: n(15) }),
            ]),
          ],
          { paddingTop: n(26) },
        ),
        m.part(
          "Figure",
          0,
          [
            g.title("212", {
              size,
              weight: 800,
              lh: 0.86,
              ls: -0.07,
              nowrap: true,
              style: { marginLeft: -n(12) },
            }),
            g.text(
              "kilowatt hours went through your meter. That is 46 fewer than in November, and you did not even have to be cold.",
              {
                size: n(m.phone ? 18 : 21),
                lh: 1.35,
                weight: 500,
                style: { paddingTop: n(18) },
              },
            ),
          ],
          { paddingTop: n(34) },
        ),
        m.part(
          "Year",
          8,
          [
            s.vec(chart, m.inner, h),
            s.row(
              "Months",
              gap,
              "JFMAMJJASOND".split("").map((letter, i) =>
                g.text(letter, {
                  size: n(13),
                  align: "center",
                  weight: i === 11 ? 600 : 400,
                  name: `Month ${i + 1}`,
                  style: { width: Math.floor(bw), flexGrow: 1 },
                }),
              ),
            ),
          ],
          { flexGrow: 1, justifyContent: "center", paddingTop: n(24), paddingBottom: n(24) },
        ),
        m.part("Facts", 0, [
          s.row(
            "Facts",
            n(20),
            [
              fact("€48.76", "to pay on the 15th"),
              fact("71%", "came off roofs in your street"),
              fact("€9.20", "your share as a member"),
            ],
            { alignItems: "flex-start" },
          ),
        ]),
        m.part(
          "Action",
          0,
          [
            s.button("Open the bill", {
              height: n(54),
              size: n(17),
              radius: 0,
              icon: "arrow-right",
              side: "end",
              style: { alignSelf: "stretch", justifyContent: "space-between" },
            }),
          ],
          { paddingTop: n(28) },
        ),
        m.foot("Weir Street Energy, owned by the 412 homes it serves"),
      ]),
    ];
  },
};

export const batch: Design = {
  email: (g) => {
    const { s, W } = g;
    const m = mail(g);
    const { n } = m;
    const glazes: [string, string, string][] = [
      ["#D8D2C4", "Ash", "61 left"],
      ["#6E8A8C", "Harbour", "48 left"],
      ["#9A5B3C", "Rust", "50 left"],
      ["#2D2F33", "Slate", "all gone"],
    ];
    const chip = Math.round((m.inner - n(14) * 3) / 4);
    return [
      m.page([
        g.cover(
          "mug",
          { x: 0, y: 0, w: W, h: n(560) },
          [
            g.text("Kiln 9", {
              size: n(18),
              font: "display",
              weight: 400,
              style: { color: BLACK },
            }),
          ],
          {
            pad: m.side,
            keep: m.phone ? "right" : "center",
            style: { ...m.flow, flexGrow: 1, flexShrink: 1, height: "auto", minHeight: n(330) },
          },
        ),
        m.part(
          "Batch",
          18,
          [
            g.title("One mug. Two hundred times. Then never again.", {
              size: n(m.phone ? 26 : 35),
              weight: 300,
              lh: 1.2,
              ls: -0.03,
            }),
            g.text(
              "We bought the last clay from the pit at Wendel before it closed. It makes two hundred mugs, thrown by one pair of hands, no two the same height.",
              { size: n(16), lh: 1.55, ink: "muted" },
            ),
          ],
          { paddingTop: n(36), paddingBottom: n(28) },
        ),
        m.part("Glazes", 0, [
          s.row(
            "Glazes",
            n(14),
            glazes.map(([color, name, left]) =>
              s.col(name, n(6), [
                s.box("Glaze", {
                  width: chip,
                  height: chip,
                  borderRadius: 9999,
                  backgroundColor: color,
                  ...(left === "all gone" && {
                    borderWidth: 1,
                    borderStyle: "solid" as const,
                    borderColor: token("muted"),
                  }),
                }),
                g.text(name, { size: n(14), align: "center" }),
                g.text(left, { size: n(13), font: "mono", align: "center", ink: "muted" }),
              ]),
            ),
            { alignItems: "flex-start" },
          ),
        ]),
        m.part(
          "Action",
          14,
          [
            s.row(
              "Price",
              n(16),
              [
                s.col(
                  "Words",
                  2,
                  [
                    g.text("€42", { size: n(28), font: "display", weight: 400 }),
                    g.text("Friday, 10:00, until they are gone", { size: n(14), ink: "muted" }),
                  ],
                  { flexGrow: 1 },
                ),
                s.button("Remind me", {
                  height: n(50),
                  size: n(15),
                  padX: n(24),
                  radius: 9999,
                  style: { flexShrink: 0 },
                }),
              ],
              { paddingTop: n(22), ...edge("border") },
            ),
          ],
          { paddingTop: n(30) },
        ),
        m.foot("Kiln 9, a workshop for nine people in Höhr"),
      ]),
    ];
  },
};

export const nursery: Design = {
  email: (g) => {
    const { s } = g;
    const m = mail(g);
    const { n } = m;
    const tall = n(m.phone ? 140 : 210);
    const plant = (key: PictureKey, name: string, latin: string, price: string) =>
      s.col(
        name,
        n(3),
        [
          m.picture(key, 10, tall, 50, 40, { width: "100%", mixBlendMode: "multiply" }),
          g.text(name, { size: n(20), font: "display", weight: 600, lh: 1.1 }),
          g.text(latin, { size: n(13), ink: "muted" }),
          g.text(price, { size: n(14), font: "mono", ink: g.s.readable("bg", "accent") }),
        ],
        { width: "33%", flexGrow: 1 },
      );
    return [
      m.page([
        m.part(
          "Masthead",
          6,
          [
            g.text("Wren & Daughters", {
              size: n(30),
              font: "display",
              weight: 600,
              align: "center",
              lh: 1.1,
            }),
            g.text("Perennials by post since 1961", { size: n(13), align: "center", ink: "muted" }),
          ],
          { paddingTop: n(28), paddingBottom: n(20) },
        ),
        s.box(
          "Plate",
          {
            position: "relative",
            flexGrow: 1,
            minHeight: n(300),
            marginLeft: m.side,
            marginRight: m.side,
            overflow: "hidden",
            ...edge("text"),
            ...edge("text", "Bottom"),
          },
          [
            g.photo(
              "peony",
              { x: 0, y: 0, w: m.inner, h: 10 },
              { y: 18, style: { height: "100%", mixBlendMode: "multiply" } },
            ),
          ],
        ),
        m.part(
          "News",
          16,
          [
            g.title("They look like nothing now. Give them until June.", {
              size: n(m.phone ? 38 : 50),
              weight: 500,
              lh: 0.98,
              ls: -0.02,
              align: "center",
            }),
            g.text(
              "Bare roots travel best while they sleep. Order by Sunday and yours leave the cold house on Tuesday, wrapped in damp paper.",
              { size: n(16), lh: 1.55, ink: "muted", align: "center" },
            ),
          ],
          { paddingTop: n(28), paddingBottom: n(28) },
        ),
        m.part("Plants", 0, [
          s.row(
            "Plants",
            n(16),
            [
              plant("tulip", "Parrot tulip", "Tulipa, ten bulbs", "€8.50"),
              plant("iris", "Blue iris", "Iris pallida", "€6.00"),
              plant("hydrangea", "Hydrangea", "H. macrophylla", "€19.00"),
            ],
            { alignItems: "flex-start" },
          ),
        ]),
        m.part(
          "Action",
          0,
          [
            s.button("Open the list", {
              height: n(50),
              size: n(16),
              padX: n(30),
              radius: 0,
              style: { alignSelf: "center" },
            }),
          ],
          { paddingTop: n(26) },
        ),
        m.foot("Wren & Daughters, The Walled Garden, Ludlow", "muted", { alignItems: "center" }),
      ]),
    ];
  },
};

/** A name written quickly, as one line of the pen. */
export const signature = (ink: Ink = "text"): Art => ({
  name: "Signature",
  width: 260,
  height: 96,
  parts: [
    {
      d: "M14 62C22 30 40 6 46 14C54 26 22 84 30 86C40 88 58 30 66 32C72 34 54 74 62 76C70 78 76 54 84 54C92 54 82 74 90 74C98 74 100 52 108 52C116 52 106 76 116 74C128 70 142 18 150 20C156 24 134 78 144 78C152 78 158 56 166 56C174 56 166 76 174 74C186 70 190 54 200 56C208 60 198 76 212 74C224 72 236 66 248 58",
      stroke: ink,
      sw: 3.2,
    },
    { d: "M70 90C120 82 176 82 226 88", stroke: ink, sw: 2 },
  ],
});

export const fromMaker: Design = {
  email: (g) => {
    const { s } = g;
    const m = mail(g);
    const { n } = m;
    const mark: Art = {
      name: "Postmark",
      width: 226,
      height: 120,
      parts: [
        { oval: [60, 60, 54, 54], stroke: "accent", sw: 3 },
        { oval: [60, 60, 36, 36], stroke: "accent", sw: 2 },
        { d: "M44 46L76 46M40 60L80 60M44 74L76 74", stroke: "accent", sw: 4 },
        ...[34, 48, 62, 76, 90].map(
          (y): Part => ({ d: `M112 ${y}q14 -8 27 0t27 0t27 0t27 0`, stroke: "accent", sw: 3 }),
        ),
      ],
    };
    const size = n(m.phone ? 17 : 22);
    const p = (text: string, extra: StyleProps = {}) =>
      g.text(text, { size, font: "mono", lh: 1.62, style: extra });
    return [
      m.page([
        m.part(
          "Head",
          0,
          [
            s.row(
              "Sender",
              0,
              [
                s.col(
                  "Address",
                  n(2),
                  [p("Tomas Reuter"), p("Bindery on the Hill"), p("14 January")],
                  { flexGrow: 1 },
                ),
                s.vec(mark, n(m.phone ? 132 : 200), n(m.phone ? 70 : 106), {
                  transform: { rotate: -8 },
                }),
              ],
              { alignItems: "flex-start" },
            ),
          ],
          { paddingTop: n(44), paddingBottom: n(60) },
        ),
        m.part(
          "Letter",
          20,
          [
            g.title("Dear Ada,", { size: n(m.phone ? 34 : 44), weight: 400, lh: 1.1, ls: -0.03 }),
            p(
              "on Monday we sew the ten thousandth notebook. I wanted you to hear it from me and not from a banner with confetti on it.",
            ),
            p(
              "When you bought number 212 there were two of us and a borrowed press. You wrote that the thread came loose. It did. We changed the knot that week, and every book since has had it.",
            ),
            p(
              "The press is ours now. There are five of us, a dog, and a shelf with the first copy of everything.",
            ),
            p(
              "So the ten thousandth is yours, if you would like it. Tell me the colour of the cover and whether you still want squares.",
            ),
          ],
          { flexGrow: 1 },
        ),
        m.part(
          "Close",
          18,
          [
            s.vec(signature(), n(200), n(74)),
            s.box(
              "Answer",
              {
                paddingTop: n(18),
                paddingBottom: n(18),
                ...edge("accent", "Top", 2),
                ...edge("accent", "Bottom", 2),
              },
              [
                g.text("Just press reply. It comes to my desk.", {
                  size,
                  font: "mono",
                  weight: 700,
                  ink: g.s.readable("bg", "accent"),
                }),
              ],
            ),
          ],
          { paddingTop: n(26), paddingBottom: n(10) },
        ),
        m.foot("Bindery on the Hill, Oberweg 2, Freiburg"),
      ]),
    ];
  },
};
