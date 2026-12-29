import {
  type Art,
  bauhaus,
  concentric,
  house,
  type Ink,
  type Part,
  poly,
  produce,
  stripes,
} from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Design, Gfx } from "./kit.ts";

export const show: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const art = H * 0.6;
    return [
      g.art(bauhaus(800, Math.round((800 * art) / W), 12), { x: 0, y: 0, w: W, h: art }),
      g.stack(
        { x: m, y: art + u * 5, w: W - m * 2, h: H - art - u * 11 },
        [
          g.title("Form follows people", {
            size: g.fit("follows", W - m * 2, u * 13, 0.56),
            lh: 0.98,
          }),
          g.text("Sixty years of everyday design from northern workshops", {
            size: u * 3.2,
            ink: "muted",
          }),
          s.row(
            "Visit",
            Math.round(u * 4),
            [
              s.col(
                "When",
                2,
                [
                  g.text("14 February – 30 May", { size: u * 3, weight: 700 }),
                  g.text("Tuesday to Sunday, 10–18", { size: u * 2.4, ink: "muted" }),
                ],
                { flexGrow: 1 },
              ),
              s.col("Where", 2, [
                g.text("Museum of Useful Forms", { size: u * 3, weight: 700, align: "right" }),
                g.text("Quay 3, free under 18", { size: u * 2.4, ink: "muted", align: "right" }),
              ]),
            ],
            { alignSelf: "stretch", alignItems: "flex-start" },
          ),
        ],
        { justify: "space-between", name: "Information" },
      ),
    ];
  },
};

export const market: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const on = s.readable("accent", "onAccent");
    return [
      g.stack(
        { x: 0, y: 0, w: W, h: H * 0.34 },
        [
          g.text("Every Saturday from April", {
            size: u * 3,
            weight: 700,
            ink: on,
            upper: true,
            ls: 0.16,
          }),
          g.title("Canal Yard Market", {
            size: g.fitLine("Canal Yard", W - m * 2, u * 17, 0.6),
            ink: on,
            lh: 0.98,
            align: "center",
          }),
        ],
        {
          align: "center",
          justify: "center",
          gap: u * 3,
          name: "Banner",
          style: { backgroundColor: token("accent"), ...padding(Math.round(m)) },
        },
      ),
      g.art(stripes(600, 40, "accent"), { x: 0, y: H * 0.34, w: W, h: W / 15 }),
      g.art(produce(), { x: W * 0.17, y: H * 0.38, w: W * 0.66, h: H * 0.38 }),
      g.stack(
        { x: m, y: H * 0.78, w: W - m * 2, h: H * 0.22 - m },
        [
          g.title("Fruit, bread, cheese and flowers", { size: u * 5, align: "center" }),
          g.text("From thirty growers within an hour of town", {
            size: u * 3.2,
            ink: "muted",
            align: "center",
          }),
          g.text("08:00 – 14:00 · Canal Yard · bring a bag", {
            size: u * 3.2,
            weight: 700,
            align: "center",
          }),
        ],
        { align: "center", justify: "space-between", name: "Details" },
      ),
    ];
  },
};

export const gym: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const on = s.readable("accent", "onAccent");
    return [
      g.art(
        poly(
          "Slant",
          Math.round(W),
          Math.round(H * 0.48),
          `M0 ${Math.round(H * 0.08)}L${W} 0L${W} ${Math.round(H * 0.45)}L0 ${Math.round(H * 0.48)}Z`,
          "accent",
        ),
        { x: 0, y: H * 0.36, w: W, h: H * 0.48 },
      ),
      g.stack(
        { x: m, y: m, w: W - m * 2 },
        [
          g.text("Millstone Row Gym", { size: u * 3.6, weight: 700, upper: true, ls: 0.2 }),
          g.title("Start strong", {
            size: g.fit("strong", W - m * 2, u * 26, 0.82),
            upper: true,
            lh: 0.92,
          }),
        ],
        { gap: u * 2, name: "Headline" },
      ),
      g.stack(
        { x: m, y: H * 0.5, w: W - m * 2 },
        [
          g.text("First month", { size: u * 5, weight: 700, ink: on, upper: true, ls: 0.1 }),
          g.title("€19", { size: u * 27, ink: on, lh: 0.95 }),
          g.text("No joining fee. Cancel any time.", { size: u * 3.4, weight: 600, ink: on }),
        ],
        {
          gap: u,
          name: "Offer",
          style: { backgroundColor: token("accent"), ...padding(Math.round(u * 3), 0) },
        },
      ),
      g.stack(
        { x: m, y: H - u * 20, w: W - m * 2, h: u * 14 },
        [
          g.text("Open 06:00 – 23:00 · coached classes daily", { size: u * 3, weight: 700 }),
          g.text("41 Foundry Road · millstonerow.example", { size: u * 3, ink: "muted" }),
        ],
        { justify: "flex-end", gap: u * 1.5, name: "Contact" },
      ),
    ];
  },
};

export const openHouse: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const facts: [string, string][] = [
      ["house", "3 bedrooms"],
      ["droplet", "2 bathrooms"],
      ["ruler", "124 m²"],
      ["trees", "South garden"],
    ];
    return [
      g.block("surface", { x: 0, y: 0, w: W, h: H * 0.53 }),
      g.art(house(), { x: W * 0.12, y: H * 0.05, w: W * 0.76, h: H * 0.47 }),
      g.stack(
        { x: m, y: H * 0.57, w: W - m * 2, h: H * 0.43 - m },
        [
          g.tag("Open house", u * 2.8),
          g.title("18 Alder Crescent", { size: g.fit("Crescent", W - m * 2, u * 11, 0.62) }),
          s.grid(
            "Facts",
            2,
            Math.round(u * 2.4),
            facts.map(([icon, label]) =>
              s.row("Fact", Math.round(u * 2), [
                s.icon(icon, Math.round(u * 4.5), "accent"),
                g.text(label, { size: u * 3.2, weight: 600 }),
              ]),
            ),
            { alignSelf: "stretch" },
          ),
          g.text("Sunday 12 January, 11:00 – 14:00", { size: u * 3.8, weight: 700 }),
          g.text("Medlar Homes · 030 23125 142 · €465,000", { size: u * 2.8, ink: "muted" }),
        ],
        { justify: "space-between", name: "Listing" },
      ),
    ];
  },
};

/** Business cards are small: sizes come from the card height. */
const cardText = (
  g: Gfx,
  content: string,
  size: number,
  rest: Partial<Parameters<Gfx["text"]>[1]> = {},
) => g.text(content, { size: g.u * size, lh: 1.3, nowrap: true, ...rest });

export const cardStudio: Design = {
  front: (g) => {
    const { W, H, u, s } = g;
    const on = s.readable("accent", "onAccent");
    return [
      g.stack(
        { x: 0, y: 0, w: W, h: H },
        [
          cardText(g, "Studio Vesterlo", 13, { weight: 700, font: "display", ink: on }),
          cardText(g, "Identity and wayfinding", 6, { ink: on }),
        ],
        {
          justify: "flex-end",
          gap: u * 1.5,
          name: "Mark",
          style: { backgroundColor: token("accent"), ...padding(Math.round(u * 9)) },
        },
      ),
      g.art(
        concentric(400, 3),
        { x: W - H * 0.72, y: -H * 0.36, w: H * 1.08, h: H * 1.08 },
        { opacity: 0.45 },
      ),
    ];
  },
  back: (g) => {
    const { W, H, u, s } = g;
    const contact: [string, string][] = [
      ["mail", "ingrid@studiovesterlo.example"],
      ["phone", "+47 55 55 01 90"],
      ["map-pin", "Strandgaten 8, Bergen"],
    ];
    return [
      g.block("accent", { x: 0, y: 0, w: u * 4, h: H }),
      g.stack(
        { x: u * 13, y: u * 10, w: W - u * 20, h: H - u * 20 },
        [
          s.col("Person", 2, [
            cardText(g, "Ingrid Solberg", 9.5, { weight: 700, font: "display" }),
            cardText(g, "Design director", 6, { ink: "muted" }),
          ]),
          s.col(
            "Contact",
            Math.round(u * 2.4),
            contact.map(([icon, value]) =>
              s.row("Contact line", Math.round(u * 3), [
                s.icon(icon, Math.max(8, Math.round(u * 6.4)), "accent"),
                cardText(g, value, 5.8),
              ]),
            ),
          ),
        ],
        { justify: "space-between", name: "Details" },
      ),
    ];
  },
};

/** The engine-turned rosette of old deeds: one oval, turned step by step. */
const rosette = (ink: Ink): Art => ({
  name: "Rosette",
  width: 200,
  height: 200,
  parts: [
    ...Array.from(
      { length: 24 },
      (_, i): Part => ({
        oval: [0, 0, 96, 40],
        stroke: ink,
        sw: 0.7,
        at: { x: 100, y: 100, rotate: i * 7.5 },
      }),
    ),
    { oval: [100, 100, 98, 98], stroke: ink, sw: 1.2 },
    { oval: [100, 100, 34, 34], stroke: ink, sw: 1.2 },
  ],
});

/** A notary's card is the last line of a deed: the name stands where one signs. */
export const cardClassic: Design = {
  front: (g) => {
    const { W, H, u, s } = g;
    const m = u * 9;
    const line = H * 0.66;
    const size = Math.min(
      u * 15,
      g.fill("Elias Vantongeren", W - m * 2, { weight: 500, ls: -0.01 }),
    );
    return [
      g.put(
        "Signed in the presence of",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 5.6, ink: "muted", nowrap: true },
      ),
      g.put(
        "Elias Vantongeren",
        { x: m, y: line - size * 1.16, w: W - m },
        { size, font: "display", weight: 500, lh: 1.1, ls: -0.01, nowrap: true },
      ),
      s.box("Line to sign on", {
        ...g.place({ x: m, y: line, w: W - m * 2, h: Math.max(1, u * 0.5) }),
        backgroundColor: token("text"),
      }),
      g.put(
        "Notary, Ghent",
        { x: m, y: H - m - u * 7, w: W - m * 2 },
        { size: u * 5.6, nowrap: true },
      ),
    ];
  },
  back: (g) => {
    const { W, H, u, s } = g;
    const on = s.readable("accent", "onAccent");
    const m = u * 9;
    const r = H * 1.12;
    return [
      s.box(
        "Back",
        {
          ...g.place({ x: 0, y: 0, w: W, h: H }),
          backgroundColor: token("accent"),
          overflow: "hidden",
        },
        [
          g.art(rosette(on), { x: W - r * 0.66, y: (H - r) / 2, w: r, h: r }, { opacity: 0.55 }),
          g.put(
            "Vantongeren & Co",
            { x: m, y: m, w: W * 0.6 },
            { size: u * 8, font: "display", weight: 500, lh: 1.1, ink: on, nowrap: true },
          ),
          g.put(
            "12 Court Lane, Ghent\n+32 9 555 01 27\nelias@vantongeren.example",
            { x: m, y: H - m - u * 5.6 * 1.45 * 3, w: W * 0.6 },
            { size: u * 5.6, lh: 1.45, ink: on },
          ),
        ],
      ),
    ];
  },
};
