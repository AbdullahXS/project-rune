import { bauhaus, burst, concentric, house, poly, produce, stripes } from "../art.ts";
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
                g.text("Museum of Making", { size: u * 3, weight: 700, align: "right" }),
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
          g.text("Ironworks Gym", { size: u * 3.6, weight: 700, upper: true, ls: 0.2 }),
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
          g.text("41 Foundry Road · ironworks.example", { size: u * 3, ink: "muted" }),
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
          g.text("Juniper Homes · 020 555 0142 · €465,000", { size: u * 2.8, ink: "muted" }),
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
          cardText(g, "Studio Norr", 13, { weight: 700, font: "display", ink: on }),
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
      ["mail", "ingrid@studionorr.example"],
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

export const cardClassic: Design = {
  front: (g) => {
    const { W, H, u, s } = g;
    return [
      g.stack(
        { x: u * 8, y: u * 8, w: W - u * 16, h: H - u * 16 },
        [
          cardText(g, "Elias Vantongeren", 12, { font: "display", weight: 500 }),
          g.rule(u * 14, Math.max(1, u * 0.6)),
          cardText(g, "Notary and legal adviser", 5.6, { upper: true, ls: 0.18, ink: "muted" }),
        ],
        { align: "center", justify: "center", gap: u * 4, name: "Name" },
      ),
    ];
  },
  back: (g) => {
    const { W, H, u, s } = g;
    return [
      g.stack(
        { x: u * 10, y: u * 10, w: W - u * 20, h: H - u * 20 },
        [
          cardText(g, "Vantongeren & Co", 9, {
            font: "display",
            weight: 600,
            ink: s.readable("bg", "accent"),
          }),
          s.col(
            "Contact",
            2,
            ["12 Court Lane, Ghent", "+32 9 555 01 27", "elias@vantongeren.example"].map((line) =>
              cardText(g, line, 6),
            ),
            { alignItems: "center" },
          ),
        ],
        { align: "center", justify: "space-between", name: "Office" },
      ),
    ];
  },
};
