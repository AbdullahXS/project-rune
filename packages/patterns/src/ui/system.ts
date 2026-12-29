/** A starter design-system sheet: colour, type, controls and patterns as components. */
import type { NodeSpec } from "@rune/document";
import type { Ink } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Screens, TabItem, Ui } from "./kit.ts";

const MENU: TabItem[] = [
  { icon: "palette", label: "Foundations", key: "foundations" },
  { icon: "type", label: "Type", key: "type" },
  { icon: "toggle-left", label: "Controls", key: "controls" },
  { icon: "layers", label: "Patterns", key: "patterns" },
];

const sheet = (u: Ui, key: string, title: string, note: string, content: NodeSpec[]) =>
  u.desktop([
    u.sidebar("Muddy Margins UI", "layers", MENU, key, ["Ines Duarte", "Design systems"]),
    u.main([u.topbar(title, note), ...content], 24),
  ]);

const group = (u: Ui, title: string, children: NodeSpec[]) =>
  u.s.card(
    title,
    [u.s.heading(title, 2, { size: 15 }), ...children],
    { alignItems: "stretch", flexShrink: 0 },
    14,
  );

export const system: Screens = {
  foundations: (u) => {
    const { s } = u;
    const swatches: [string, Ink][] = [
      ["Background", "bg"],
      ["Surface", "surface"],
      ["Text", "text"],
      ["Muted", "muted"],
      ["Accent", "accent"],
      ["Highlight", "pop"],
      ["Border", "border"],
    ];
    return sheet(
      u,
      "foundations",
      "Foundations",
      "Colour, spacing and corner radius. Change a token and every screen follows.",
      [
        group(u, "Colour", [
          s.grid(
            "Swatches",
            7,
            12,
            swatches.map(([name, ink]) =>
              s.col(
                "Swatch",
                8,
                [
                  s.box("Chip", {
                    height: 110,
                    borderRadius: u.radius,
                    backgroundColor: token(ink),
                    borderWidth: 1,
                    borderStyle: "solid",
                    borderColor: token("border"),
                  }),
                  s.text(name, { size: 13, weight: 700 }),
                  s.text(s.hex(ink).toUpperCase(), { size: 12, ink: "muted", font: "mono" }),
                ],
                { alignItems: "stretch" },
              ),
            ),
          ),
        ]),
        s.row(
          "Scales",
          24,
          [
            s.col(
              "Spacing group",
              0,
              [
                group(
                  u,
                  "Spacing",
                  [4, 8, 16, 24, 40].map((v) =>
                    s.row("Space", 12, [
                      s.text(`${v} px`, { size: 13, ink: "muted", style: { width: 48 } }),
                      s.box("Bar", {
                        width: v * 6,
                        height: 12,
                        borderRadius: 3,
                        backgroundColor: token("accent"),
                      }),
                    ]),
                  ),
                ),
              ],
              { flexGrow: 1, alignItems: "stretch" },
            ),
            s.col(
              "Radius group",
              0,
              [
                group(u, "Radius", [
                  s.row(
                    "Radii",
                    20,
                    [0, 6, 12, 9999].map((r) =>
                      s.col(
                        "Radius sample",
                        8,
                        [
                          s.box("Shape", {
                            width: 88,
                            height: 88,
                            borderRadius: r,
                            backgroundColor: token("bg"),
                            borderWidth: 2,
                            borderStyle: "solid",
                            borderColor: token("accent"),
                          }),
                          s.text(r === 9999 ? "Full" : `${r} px`, { size: 12, ink: "muted" }),
                        ],
                        { alignItems: "center" },
                      ),
                    ),
                  ),
                ]),
              ],
              { flexGrow: 1, alignItems: "stretch" },
            ),
          ],
          { alignItems: "stretch" },
        ),
      ],
    );
  },
  type: (u) => {
    const { s } = u;
    const scale: [string, number, "display" | "body", number, string][] = [
      ["Display", 56, "display", 700, "Ship the thing you mean"],
      ["Heading 1", 36, "display", 700, "Every project starts with a list"],
      ["Heading 2", 24, "display", 700, "Plan, make, check, share"],
      ["Body large", 18, "body", 400, "Body copy should be easy to read at arm's length."],
      ["Body", 15, "body", 400, "Use it for descriptions, help text and table cells."],
      ["Caption", 12, "body", 600, "UPDATED 12 MINUTES AGO"],
    ];
    return sheet(
      u,
      "type",
      "Type",
      s.theme.fonts.display.family === s.theme.fonts.body.family
        ? `${s.theme.fonts.body.family} for everything; size and weight make the difference.`
        : `${s.theme.fonts.display.family} for headings, ${s.theme.fonts.body.family} for reading.`,
      [
        group(
          u,
          "Scale",
          scale.map(([name, size, font, weight, sample]) =>
            s.row(
              "Type row",
              24,
              [
                s.text(`${name} · ${size}`, {
                  size: 12,
                  ink: "muted",
                  weight: 700,
                  style: { width: 130, flexShrink: 0 },
                }),
                s.text(sample, { size, font, weight, style: { flexGrow: 1 } }),
              ],
              { ...padding(8, 0) },
            ),
          ),
        ),
        s.row(
          "In use",
          16,
          (
            [
              [
                "Release note",
                "Drafts now save themselves",
                "Close the window whenever you like. Your last words are there when you come back, on every device you use.",
                "bg",
              ],
              [
                "Warning",
                "Three people are still editing",
                "If you archive this project now, they lose what they have not saved. Ask them first, or wait until tonight.",
                "surface",
              ],
            ] as const
          ).map(([kind, title, text, fill]) =>
            s.card(
              kind,
              [
                s.text(kind, { size: 12, weight: 600, ink: "muted" }),
                s.heading(title, 2, { size: 24 }),
                s.text(text, { size: 15, lh: 1.55, style: { maxWidth: 440 } }),
              ],
              {
                ...padding(24),
                flexGrow: 1,
                width: 10,
                backgroundColor: token(fill),
                borderWidth: 1,
                borderStyle: "solid",
                borderColor: token("border"),
              },
              8,
            ),
          ),
          { alignItems: "stretch", flexShrink: 0 },
        ),
      ],
    );
  },
  controls: (u) => {
    const { s } = u;
    const half = (title: string, children: NodeSpec[]) =>
      s.col(`${title} column`, 0, [group(u, title, children)], {
        alignItems: "stretch",
        minWidth: 0,
      });
    return sheet(
      u,
      "controls",
      "Controls",
      "Buttons, fields and switches. Each is one component you can reuse.",
      [
        s.grid("Control groups", 2, 24, [
          half("Buttons", [
            s.row("Row", 12, [
              u.primary("Primary"),
              u.secondary("Secondary"),
              u.action("Quiet", undefined, { fill: "none", ink: s.readable("surface", "accent") }),
            ]),
            s.row("Row", 12, [
              u.action("Add item", undefined, { icon: "plus" }),
              u.action("Download", undefined, {
                icon: "download",
                fill: "surface",
                ink: "text",
                line: "border",
              }),
              u.action("Next", undefined, {
                icon: "arrow-right",
                side: "end",
                fill: "text",
                ink: "bg",
              }),
            ]),
            s.row("Row", 12, [
              u.roundButton("heart", "Save", undefined, "bg"),
              u.roundButton("share-2", "Share", undefined, "bg"),
              u.roundButton("ellipsis", "More", undefined, "bg"),
            ]),
          ]),
          half("Fields", [
            u.input("Text", "A value"),
            u.input("With icon", "search term", "search"),
          ]),
          half("Switches", [
            u.toggle("Enabled", "The setting is on", true),
            u.toggle("Disabled", "The setting is off", false),
          ]),
          half("Selection and progress", [
            u.chips(["Selected", "Option", "Option"]),
            u.progress(25),
            u.progress(60),
            u.progress(90, "pop"),
          ]),
        ]),
      ],
    );
  },
  patterns: (u) => {
    const { s } = u;
    return sheet(u, "patterns", "Patterns", "Combinations that come up in most products.", [
      s.row("Stats", 16, [
        u.stat("Active users", "2,408", "+8% this week"),
        u.stat("Conversion", "3.9%", "+0.4 points"),
        u.stat("Response time", "182 ms", "-21 ms"),
      ]),
      s.row(
        "Lists",
        24,
        [
          s.col(
            "List group",
            0,
            [
              group(u, "List rows", [
                u.rows([
                  { icon: "bell", title: "Notification", sub: "Something happened" },
                  { icon: "mail", title: "Message", sub: "From a teammate" },
                  { icon: "calendar", title: "Event", sub: "Tomorrow at 10:00" },
                ]),
              ]),
            ],
            { flexGrow: 1, alignItems: "stretch" },
          ),
          s.col(
            "Empty group",
            0,
            [
              group(u, "Empty state", [
                s.col(
                  "Nothing",
                  10,
                  [
                    s.badge("inbox", 64, "bg", "accent", 9999),
                    s.text("No reports yet", { size: 17, weight: 700, align: "center" }),
                    s.text("Create one to see it here.", {
                      size: 13,
                      ink: "muted",
                      align: "center",
                    }),
                    u.action("New report", undefined, { icon: "plus" }),
                  ],
                  { alignItems: "center", ...padding(20) },
                ),
              ]),
            ],
            { flexGrow: 1, alignItems: "stretch" },
          ),
        ],
        { alignItems: "flex-start" },
      ),
      u.table(
        "Records",
        ["Name", "Owner", "Status"],
        [
          ["Website refresh", "Ines", "In progress"],
          ["Mobile app", "Ravi", "Review"],
          ["Annual report", "Lena", "Done"],
        ],
      ),
    ]);
  },
};
