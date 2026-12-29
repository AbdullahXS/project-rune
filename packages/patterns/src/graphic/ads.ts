/** Banner ads adapt to their shape: a strip, a column or a block. */
import type { NodeSpec } from "@rune/document";
import { cup, dot, phoneMock } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Design, Gfx } from "./kit.ts";

interface Ad {
  brand: string;
  headline: string;
  short: string;
  note: string;
  call: string;
  art: () => ReturnType<typeof cup>;
}

const shape = (W: number, H: number) =>
  W / H >= 2.2 ? "strip" : H / W >= 1.8 ? "column" : "block";

function banner(g: Gfx, ad: Ad): NodeSpec[] {
  const { W, H, u, s } = g;
  const on = s.readable("accent", "onAccent");
  const fill = { backgroundColor: token("accent") };
  const call = (height: number, size: number) =>
    s.button(ad.call, {
      fill: "bg",
      ink: "text",
      height: Math.round(height),
      size: Math.round(size),
      padX: Math.round(size),
      radius: 9999,
      style: { whiteSpace: "nowrap", flexShrink: 0 },
    });
  // The drawings are in the colour of the banner, so they stand on a light disc.
  const seat = (size: number) =>
    s.box(
      "Picture",
      {
        width: Math.round(size),
        height: Math.round(size),
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: token("bg"),
        borderRadius: 9999,
      },
      [s.vec(ad.art(), Math.round(size * 0.84), Math.round(size * 0.84))],
    );
  const kind = shape(W, H);
  if (kind === "strip") {
    const tiny = H < 70;
    return [
      g.strip(
        { x: 0, y: 0, w: W, h: H },
        [
          ...(tiny ? [] : [seat(H * 0.84)]),
          s.col(
            "Message",
            2,
            [
              g.title(tiny ? ad.short : ad.headline, {
                size: Math.min(H * (tiny ? 0.3 : 0.24), W / 24),
                ink: on,
                lh: 1.1,
              }),
              ...(tiny
                ? []
                : [
                    g.text(ad.brand, {
                      size: Math.max(8, H * 0.12),
                      ink: on,
                      weight: 700,
                      nowrap: true,
                    }),
                  ]),
            ],
            { flexGrow: 1, minWidth: 0 },
          ),
          call(Math.min(72, H * 0.5), Math.max(9, Math.min(H * 0.14, W * 0.022))),
        ],
        {
          gap: Math.max(6, H * 0.12),
          name: "Banner",
          style: { ...fill, ...padding(0, Math.round(Math.max(8, H * 0.14))) },
        },
      ),
    ];
  }
  if (kind === "column") {
    const m = W * 0.1;
    // Type follows the width, held back when the column is not very tall.
    const k = Math.min(W, H / 2.4);
    return [
      g.stack(
        { x: 0, y: 0, w: W, h: H },
        [
          g.text(ad.brand, {
            size: k * 0.075,
            weight: 700,
            ink: on,
            upper: true,
            ls: 0.14,
            align: "center",
          }),
          g.title(ad.headline, { size: k * 0.13, ink: on, align: "center", lh: 1.08 }),
          seat(k * 0.8),
          g.text(ad.note, { size: k * 0.072, ink: on, align: "center", lh: 1.35 }),
          call(k * 0.22, k * 0.08),
        ],
        {
          align: "center",
          justify: "space-between",
          name: "Banner",
          style: { ...fill, ...padding(Math.round(m * 1.6), Math.round(m)) },
        },
      ),
    ];
  }
  const m = u * 7;
  const art = Math.min(W, H) * 0.52;
  return [
    g.stack(
      { x: 0, y: 0, w: W, h: H },
      [
        s.col(
          "Message",
          Math.round(u * 3),
          [
            g.text(ad.brand, { size: u * 4.4, weight: 700, ink: on, upper: true, ls: 0.12 }),
            g.title(ad.headline, { size: u * 10.5, ink: on, lh: 1.05 }),
          ],
          { alignSelf: "stretch" },
        ),
        s.col(
          "Action",
          Math.round(u * 4),
          [
            g.text(ad.note, {
              size: u * 4.2,
              ink: on,
              lh: 1.3,
              style: { width: Math.round((W - m * 2) * 0.48) },
            }),
            call(u * 13, u * 4.6),
          ],
          { alignItems: "flex-start" },
        ),
      ],
      { justify: "space-between", name: "Banner", style: { ...fill, ...padding(Math.round(m)) } },
    ),
    // The picture sits in the corner the text leaves free, so it is drawn last.
    g.art(dot("bg"), { x: W - art * 1.08, y: H - art * 1.08, w: art * 1.04, h: art * 1.04 }),
    g.art(ad.art(), { x: W - art * 1.04, y: H - art * 1.04, w: art * 0.96, h: art * 0.96 }),
  ];
}

export const adApp: Design = {
  artwork: (g) =>
    banner(g, {
      brand: "Tidy",
      headline: "Plan a week you can\u00a0keep",
      short: "Plan a calmer week",
      note: "Lists, calendar and reminders in one place.",
      call: "Get the app",
      art: phoneMock,
    }),
};

export const adCoffee: Design = {
  artwork: (g) =>
    banner(g, {
      brand: "Saucer & Rye",
      headline: "Second cup on the\u00a0house",
      short: "Second cup free",
      note: "Weekdays before ten, until 31 January.",
      call: "Find us",
      art: cup,
    }),
};
