/**
 * Ready-made parts to drop into a section or onto a free artboard: interface parts and graphic
 * elements. Each is an ordinary frame coloured by the project's own tokens.
 */
import type { NodeSpec, StyleProps, VisualDNA } from "@rune/document";
import { arches, barChart, burst, donut, lineChart, seal, squiggle } from "./art.ts";
import { type ColorName, createKit } from "./kit.ts";
import type { AssetSink } from "./types.ts";

export type BlockGroup = "ui" | "graphic";

export interface BlockDefinition {
  id: string;
  name: string;
  group: BlockGroup;
  category: string;
  keywords: string;
  /** Natural size in pixels before scaling. */
  width: number;
  height: number;
  build(ctx: BlockContext): NodeSpec;
}

export interface BlockContext {
  dna: VisualDNA;
  assets: AssetSink;
  /** Multiplies every length, so graphic elements suit large canvases. */
  scale?: number;
  /** Widest the part may be, in pixels. */
  maxWidth?: number;
}

/** Drawing helpers bound to one project's identity and scale. */
function tools({ dna, assets, scale = 1, maxWidth }: BlockContext) {
  const kit = createKit(dna);
  const n = (v: number) => Math.round(v * scale);
  const color = (name: ColorName) => kit.color(name);
  const font = (key: "display" | "body"): StyleProps =>
    Object.hasOwn(dna.font, key) ? { fontFamily: { token: `font.${key}` } } : {};

  const box = (name: string, style: StyleProps, children: NodeSpec[] = []): NodeSpec => ({
    type: "frame",
    name,
    style: { base: style },
    children,
  });
  const col = (name: string, gap: number, children: NodeSpec[], style: StyleProps = {}) =>
    box(name, { display: "flex", flexDirection: "column", gap: n(gap), ...style }, children);
  const row = (name: string, gap: number, children: NodeSpec[], style: StyleProps = {}) =>
    box(
      name,
      { display: "flex", flexDirection: "row", alignItems: "center", gap: n(gap), ...style },
      children,
    );
  const pad = (y: number, x = y): StyleProps => ({
    paddingTop: n(y),
    paddingRight: n(x),
    paddingBottom: n(y),
    paddingLeft: n(x),
  });
  const line = (ink: ColorName = "border", w = 1): StyleProps => ({
    borderWidth: n(w),
    borderStyle: "solid",
    borderColor: color(ink),
  });
  /** The root frame of a block: its natural width, narrowed to what the canvas allows. */
  const root = (name: string, width: number, style: StyleProps, children: NodeSpec[]) =>
    col(name, 12, children, {
      width: maxWidth ? Math.min(n(width), maxWidth) : n(width),
      maxWidth: "100%",
      ...style,
    });
  const card = (name: string, width: number, children: NodeSpec[], style: StyleProps = {}) =>
    root(
      name,
      width,
      { backgroundColor: color("surface"), borderRadius: n(14), ...pad(20), ...line(), ...style },
      children,
    );

  const text = (
    content: string,
    size: number,
    ink: ColorName = "text",
    style: StyleProps = {},
  ): NodeSpec => ({
    type: "text",
    props: { text: content },
    style: {
      base: {
        ...font(size >= 22 ? "display" : "body"),
        fontSize: Math.min(400, n(size)),
        lineHeight: size >= 22 ? 1.15 : 1.4,
        color: color(ink),
        ...style,
      },
    },
  });
  const strong = (content: string, size: number, ink: ColorName = "text", style: StyleProps = {}) =>
    text(content, size, ink, { fontWeight: 700, ...style });

  const icon = (
    name: string,
    size = 20,
    ink: "text" | "muted" | "accent" | "onAccent" = "text",
  ): NodeSpec => ({
    type: "icon",
    name: `Icon ${name}`,
    a11y: { decorative: true },
    props: { assetId: assets.icon(name, ink) },
    style: { base: { width: n(size), height: n(size), flexShrink: 0 } },
  });

  const button = (
    label: string,
    o: {
      icon?: string;
      side?: "start" | "end";
      kind?: "primary" | "secondary" | "ghost";
      aria?: string;
      style?: StyleProps;
    } = {},
  ): NodeSpec => {
    const kind = o.kind ?? "primary";
    const ink = kind === "primary" ? "onAccent" : "text";
    return {
      type: "button",
      name: label || o.aria || "Button",
      ...(o.aria && { a11y: { label: o.aria } }),
      props: {
        label,
        href: "#",
        variant: kind,
        ...(o.icon && { icon: { assetId: assets.icon(o.icon, ink), side: o.side ?? "start" } }),
      },
      style: {
        base: {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: n(8),
          minHeight: n(44),
          ...pad(0, label ? 18 : 0),
          ...(!label && { width: n(44), height: n(44) }),
          ...(kind === "secondary" ? line() : { borderWidth: 0 }),
          borderRadius: n(10),
          backgroundColor: kind === "primary" ? color("accent") : "transparent",
          color: color(ink),
          ...font("body"),
          fontSize: n(15),
          fontWeight: 600,
          ...o.style,
        },
      },
    };
  };

  const vector = (
    art: Parameters<AssetSink["art"]>[0],
    width: number | "100%",
    style: StyleProps = {},
  ): NodeSpec => ({
    type: "vector",
    name: art.name,
    a11y: { decorative: true },
    props: { assetId: assets.art(art) },
    style: {
      base: {
        width: width === "100%" ? width : n(width),
        aspectRatio: `${art.width}/${art.height}`,
        flexShrink: 0,
        ...style,
      },
    },
  });

  const fill = (ink: ColorName) => color(ink);
  return { n, box, col, row, pad, line, root, card, text, strong, icon, button, vector, fill };
}

type Tools = ReturnType<typeof tools>;

const block = (
  group: BlockGroup,
  category: string,
  id: string,
  name: string,
  [width, height]: [number, number],
  keywords: string,
  draw: (t: Tools) => NodeSpec,
): BlockDefinition => ({
  id,
  name,
  group,
  category,
  keywords,
  width,
  height,
  build: (ctx) => draw(tools(ctx)),
});

const field = (t: Tools, label: string, value: string, icon: string, ink: ColorName = "muted") =>
  t.col(`Field ${label}`, 6, [
    t.strong(label, 13),
    t.row("Input", 10, [t.icon(icon, 18, "muted"), t.text(value, 15, ink)], {
      ...t.pad(12, 14),
      ...t.line(),
      borderRadius: t.n(10),
      backgroundColor: t.fill("bg"),
    }),
  ]);

const toggle = (t: Tools, label: string, on: boolean) =>
  t.row(
    `Toggle ${label}`,
    12,
    [
      t.text(label, 15),
      t.box(
        on ? "Switch on" : "Switch off",
        {
          display: "flex",
          justifyContent: on ? "flex-end" : "flex-start",
          width: t.n(46),
          flexShrink: 0,
          ...t.pad(3),
          borderRadius: 9999,
          backgroundColor: t.fill(on ? "accent" : "border"),
        },
        [
          t.box("Knob", {
            width: t.n(20),
            height: t.n(20),
            borderRadius: 9999,
            backgroundColor: t.fill(on ? "onAccent" : "bg"),
          }),
        ],
      ),
    ],
    { justifyContent: "space-between" },
  );

const listRow = (t: Tools, icon: string, title: string, sub: string, value: string) =>
  t.row(`Row ${title}`, 12, [
    t.box(
      "Row icon",
      {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: t.n(40),
        height: t.n(40),
        flexShrink: 0,
        borderRadius: t.n(10),
        backgroundColor: t.fill("bg"),
      },
      [t.icon(icon, 20)],
    ),
    t.col("Row text", 0, [t.strong(title, 15), t.text(sub, 13, "muted")], { flexGrow: 1 }),
    t.strong(value, 15),
  ]);

export const BLOCKS: readonly BlockDefinition[] = [
  // ── interface parts ─────────────────────────────────────────────────────────
  block(
    "ui",
    "Buttons",
    "ui-buttons-icon",
    "Buttons with icons",
    [420, 44],
    "button icon action",
    (t) =>
      t.row(
        "Buttons with icons",
        12,
        [
          t.button("New item", { icon: "plus" }),
          t.button("Share", { icon: "share-2", kind: "secondary" }),
          t.button("Next", { icon: "arrow-right", side: "end", kind: "ghost" }),
        ],
        { flexWrap: "wrap" },
      ),
  ),
  block("ui", "Buttons", "ui-icon-buttons", "Icon buttons", [212, 44], "button icon toolbar", (t) =>
    t.row("Icon buttons", 12, [
      t.button("", { icon: "plus", aria: "Add" }),
      t.button("", { icon: "search", aria: "Search", kind: "secondary" }),
      t.button("", { icon: "bell", aria: "Notifications", kind: "secondary" }),
      t.button("", { icon: "settings", aria: "Settings", kind: "secondary" }),
    ]),
  ),
  block("ui", "Inputs", "ui-inputs", "Text inputs", [340, 158], "form field email password", (t) =>
    t.root("Text inputs", 340, {}, [
      field(t, "Email", "you@example.com", "mail"),
      field(t, "Password", "••••••••••", "lock"),
    ]),
  ),
  block("ui", "Inputs", "ui-search", "Search field", [340, 48], "search filter find", (t) =>
    t.root("Search field", 340, {}, [
      t.row("Search", 10, [t.icon("search", 18, "muted"), t.text("Search orders", 15, "muted")], {
        ...t.pad(12, 16),
        ...t.line(),
        borderRadius: 9999,
        backgroundColor: t.fill("surface"),
      }),
    ]),
  ),
  block("ui", "Toggles", "ui-toggles", "Switches", [340, 144], "toggle switch settings", (t) =>
    t.card("Switches", 340, [
      toggle(t, "Email updates", true),
      toggle(t, "Push alerts", false),
      toggle(t, "Weekly summary", true),
    ]),
  ),
  block("ui", "Tabs", "ui-tabs", "Tabs", [340, 44], "tabs segmented switcher", (t) =>
    t.root("Tabs", 340, {}, [
      t.row(
        "Tab strip",
        4,
        ["Overview", "Activity", "Files"].map((label, i) =>
          t.button(label, {
            kind: i === 0 ? "primary" : "ghost",
            style: { flexGrow: 1, minHeight: t.n(36) },
          }),
        ),
        { ...t.pad(4), ...t.line(), borderRadius: t.n(14) },
      ),
    ]),
  ),
  block("ui", "Tables", "ui-table", "Data table", [560, 250], "table rows columns admin", (t) =>
    t.card(
      "Data table",
      560,
      [
        ["Customer", "Status", "Total"],
        ["Oakridge Dental", "Paid", "€1,240"],
        ["Bluefin Studio", "Due", "€480"],
        ["Verdant Farms", "Paid", "€2,015"],
        ["Cinder & Co", "Draft", "€96"],
      ].flatMap((cells, i) => [
        t.box(
          i === 0 ? "Head" : `Record ${i}`,
          { display: "grid", gridColumns: 3, gap: t.n(12) },
          cells.map((c) => (i === 0 ? t.strong(c, 12, "muted") : t.text(c, 14))),
        ),
        ...(i < 4 ? [t.box("Rule", { height: 1, backgroundColor: t.fill("border") })] : []),
      ]),
    ),
  ),
  block("ui", "Cards", "ui-stat-card", "Stat card", [240, 150], "metric kpi number", (t) =>
    t.card("Stat card", 240, [
      t.row("Stat head", 8, [t.text("Revenue", 13, "muted"), t.icon("trending-up", 18, "accent")], {
        justifyContent: "space-between",
      }),
      t.strong("€18,240", 30),
      t.text("12% more than last month", 13, "muted"),
    ]),
  ),
  block("ui", "Cards", "ui-list-card", "List card", [340, 220], "list rows transactions", (t) =>
    t.card("List card", 340, [
      t.strong("Recent", 16),
      listRow(t, "coffee", "Morning Roast", "Today, 08:12", "€4.60"),
      listRow(t, "bus", "City transit", "Yesterday", "€2.90"),
      listRow(t, "book-open", "Page & Pine", "Monday", "€18.00"),
    ]),
  ),
  block(
    "ui",
    "Navigation",
    "ui-tab-bar",
    "Bottom navigation",
    [360, 70],
    "tab bar mobile nav",
    (t) =>
      t.root("Bottom navigation", 360, {}, [
        t.row(
          "Items",
          4,
          (
            [
              ["house", "Home"],
              ["search", "Search"],
              ["heart", "Saved"],
              ["user", "Profile"],
            ] as const
          ).map(([icon, label], i) =>
            t.col(
              label,
              4,
              [
                t.icon(icon, 22, i === 0 ? "accent" : "muted"),
                t.text(label, 12, i === 0 ? "text" : "muted", { fontWeight: i === 0 ? 700 : 500 }),
              ],
              { alignItems: "center", flexGrow: 1 },
            ),
          ),
          { ...t.pad(10), ...t.line(), borderRadius: t.n(16), backgroundColor: t.fill("surface") },
        ),
      ]),
  ),
  block("ui", "Navigation", "ui-top-bar", "App bar", [360, 56], "header title back", (t) =>
    t.root("App bar", 360, {}, [
      t.row(
        "Bar",
        12,
        [
          t.button("", { icon: "chevron-left", aria: "Back", kind: "secondary" }),
          t.strong("Details", 18, "text", { flexGrow: 1, textAlign: "center" }),
          t.button("", { icon: "ellipsis", aria: "More", kind: "secondary" }),
        ],
        { ...t.pad(6) },
      ),
    ]),
  ),
  block(
    "ui",
    "Dialogs",
    "ui-modal",
    "Confirm dialog",
    [340, 210],
    "modal popup confirm delete",
    (t) =>
      t.card("Confirm dialog", 340, [
        t.row("Dialog head", 8, [t.strong("Delete this file?", 18), t.icon("x", 20, "muted")], {
          justifyContent: "space-between",
        }),
        t.text("It will be removed for everyone on the team. This cannot be undone.", 14, "muted"),
        t.row(
          "Dialog actions",
          10,
          [t.button("Keep it", { kind: "secondary" }), t.button("Delete", { icon: "trash" })],
          { justifyContent: "flex-end" },
        ),
      ]),
  ),
  block("ui", "Empty states", "ui-empty", "Empty state", [340, 270], "empty nothing yet", (t) =>
    t.card(
      "Empty state",
      340,
      [
        t.vector(arches(300, 200), 180),
        t.strong("Nothing here yet", 18),
        t.text("Add your first item and it will show up here.", 14, "muted", {
          textAlign: "center",
        }),
        t.button("Add item", { icon: "plus" }),
      ],
      { alignItems: "center" },
    ),
  ),
  block("ui", "Charts", "ui-chart-bars", "Bar chart", [360, 220], "chart graph bars", (t) =>
    t.card("Bar chart", 360, [
      t.strong("Orders this week", 15),
      t.vector(barChart([12, 18, 9, 22, 17, 26, 14], 5), "100%"),
    ]),
  ),
  block("ui", "Charts", "ui-chart-line", "Line chart", [360, 220], "chart graph trend", (t) =>
    t.card("Line chart", 360, [
      t.strong("Visitors", 15),
      t.vector(lineChart([20, 32, 28, 45, 40, 58, 66]), "100%"),
    ]),
  ),
  block("ui", "Charts", "ui-chart-donut", "Donut chart", [260, 230], "chart pie share", (t) =>
    t.card("Donut chart", 260, [t.strong("Budget", 15), t.vector(donut([46, 30, 24]), 150)], {
      alignItems: "center",
    }),
  ),

  // ── graphic elements ────────────────────────────────────────────────────────
  block("graphic", "Badges", "gfx-pill", "Pill label", [150, 36], "tag new label badge", (t) =>
    t.row(
      "Pill label",
      8,
      [t.icon("star", 16, "onAccent"), t.strong("New this week", 14, "onAccent")],
      {
        ...t.pad(8, 16),
        borderRadius: 9999,
        backgroundColor: t.fill("accent"),
        alignSelf: "flex-start",
      },
    ),
  ),
  block("graphic", "Badges", "gfx-burst", "Sale burst", [200, 200], "sticker offer discount", (t) =>
    t.root("Sale burst", 200, { position: "relative", height: t.n(200) }, [
      t.vector(burst(400, 18), 200),
      t.col(
        "Burst words",
        0,
        [t.strong("-30%", 44, "onAccent"), t.strong("THIS WEEK", 13, "onAccent")],
        { position: "absolute", top: t.n(64), left: 0, width: "100%", alignItems: "center" },
      ),
    ]),
  ),
  block("graphic", "Badges", "gfx-seal", "Seal", [180, 180], "stamp award certificate", (t) =>
    t.root("Seal", 180, {}, [t.vector(seal(), 180)]),
  ),
  block("graphic", "Frames", "gfx-frame-double", "Double frame", [360, 360], "border frame", (t) =>
    t.root("Double frame", 360, { height: t.n(360), ...t.pad(10), ...t.line("text", 2) }, [
      t.box("Inner line", { height: "100%", ...t.line("accent", 1) }),
    ]),
  ),
  block(
    "graphic",
    "Frames",
    "gfx-frame-offset",
    "Offset card",
    [340, 240],
    "frame shadow card",
    (t) =>
      t.root(
        "Offset card",
        340,
        {
          backgroundColor: t.fill("accent"),
          borderRadius: t.n(8),
          paddingBottom: t.n(12),
          paddingRight: t.n(12),
        },
        [
          t.col(
            "Face",
            8,
            [
              t.strong("A framed thought", 24),
              t.text("Put the one thing worth remembering here.", 15, "muted"),
            ],
            { ...t.pad(32, 28), backgroundColor: t.fill("surface"), ...t.line("text", 2) },
          ),
        ],
      ),
  ),
  block(
    "graphic",
    "Dividers",
    "gfx-squiggle",
    "Wavy rule",
    [240, 34],
    "divider squiggle line",
    (t) => t.root("Wavy rule", 240, {}, [t.vector(squiggle(), 240)]),
  ),
  block(
    "graphic",
    "Dividers",
    "gfx-rule-label",
    "Rule with a word",
    [360, 24],
    "divider separator",
    (t) =>
      t.root("Rule with a word", 360, {}, [
        t.row("Ruled line", 14, [
          t.box("Line left", { flexGrow: 1, height: t.n(2), backgroundColor: t.fill("text") }),
          t.strong("AND ALSO", 13),
          t.box("Line right", { flexGrow: 1, height: t.n(2), backgroundColor: t.fill("text") }),
        ]),
      ]),
  ),
  block(
    "graphic",
    "Text",
    "gfx-headline",
    "Kicker and headline",
    [420, 160],
    "title heading text",
    (t) =>
      t.root("Kicker and headline", 420, {}, [
        t.strong("FIELD NOTES", 14, "text", { letterSpacing: 0.18 }),
        t.strong("Small things, made with care", 48),
      ]),
  ),
  block("graphic", "Text", "gfx-stat", "Big number", [260, 170], "statistic figure text", (t) =>
    t.root("Big number", 260, {}, [
      t.strong("84", 104),
      t.text("out of 100 would come again", 18, "muted"),
    ]),
  ),
  block("graphic", "Text", "gfx-quote", "Pull quote", [400, 190], "quote testimonial text", (t) =>
    t.root(
      "Pull quote",
      400,
      {
        borderLeftWidth: t.n(6),
        borderLeftStyle: "solid",
        borderLeftColor: t.fill("accent"),
        paddingLeft: t.n(22),
      },
      [
        t.strong("“It felt like it was made for our street.”", 30),
        t.text("A neighbour, after opening night", 15, "muted"),
      ],
    ),
  ),
  block(
    "graphic",
    "Text",
    "gfx-date-place",
    "Date and place",
    [360, 90],
    "event details text",
    (t) =>
      t.root("Date and place", 360, {}, [
        t.row("Date", 10, [t.icon("calendar", 22, "accent"), t.strong("Saturday 14 June", 22)]),
        t.row("Place", 10, [
          t.icon("map-pin", 22, "accent"),
          t.text("Grain Dock 4, from 17:00", 18),
        ]),
      ]),
  ),
  block("graphic", "Callouts", "gfx-note", "Note", [340, 120], "callout tip info", (t) =>
    t.card("Note", 340, [
      t.row("Note head", 10, [t.icon("info", 20, "accent"), t.strong("Good to know", 16)]),
      t.text("Doors open half an hour before the first set.", 14, "muted"),
    ]),
  ),
  block(
    "graphic",
    "Callouts",
    "gfx-speech",
    "Speech bubble",
    [300, 130],
    "callout bubble say",
    (t) =>
      t.root("Speech bubble", 300, { gap: 0 }, [
        t.col("Bubble", 0, [t.strong("Come and taste it first", 24, "onAccent")], {
          ...t.pad(22, 26),
          borderRadius: t.n(24),
          backgroundColor: t.fill("accent"),
        }),
        t.box("Tail", {
          width: t.n(22),
          height: t.n(22),
          marginLeft: t.n(32),
          borderBottomLeftRadius: t.n(22),
          backgroundColor: t.fill("accent"),
        }),
      ]),
  ),
  block(
    "graphic",
    "Callouts",
    "gfx-steps",
    "Numbered steps",
    [340, 170],
    "list process callout",
    (t) =>
      t.root(
        "Numbered steps",
        340,
        {},
        ["Pick a date", "Bring a friend", "Stay for supper"].map((label, i) =>
          t.row(`Step ${i + 1}`, 14, [
            t.box(
              "Number",
              {
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: t.n(40),
                height: t.n(40),
                borderRadius: 9999,
                backgroundColor: t.fill("accent"),
              },
              [t.strong(String(i + 1), 17, "onAccent")],
            ),
            t.strong(label, 20),
          ]),
        ),
      ),
  ),
];

export const getBlock = (id: string) => BLOCKS.find((b) => b.id === id);
