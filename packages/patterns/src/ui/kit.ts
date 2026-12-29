/** Shared parts of the UI kits. Repeated elements are document components with overrides. */
import type { Action, NodeSpec, ScreenTransition, StyleProps } from "@rune/document";
import type { Ink } from "../art.ts";
import { type ButtonOptions, padding, type Scene, token } from "../scene.ts";

export interface TabItem {
  icon: string;
  label: string;
  key: string;
}

export interface RowData {
  icon: string;
  title: string;
  sub: string;
  value?: string;
}

export function createUi(
  s: Scene,
  width: number,
  height: number,
  hrefs: ReadonlyMap<string, string>,
  /** Page ids of the sheets that open over a screen. */
  sheets: ReadonlyMap<string, string> = new Map(),
) {
  const radius = s.theme.radius;
  /** The link to a screen, or nothing when that screen was left out. */
  const go = (key: string) => hrefs.get(key);
  const linked = (key: string | undefined) => (key ? go(key) : undefined);

  // ── movement between screens ────────────────────────────────────────────────

  /** What a tap does, in place of a plain link. Where the screen was left out, nothing changes. */
  function tap(node: NodeSpec, action: Action | undefined): NodeSpec {
    if (!action) return node;
    const { href: _, ...props } = (node.props ?? {}) as Record<string, unknown>;
    const parts = props.overrides as Record<string, Record<string, unknown>> | undefined;
    if (parts) {
      props.overrides = Object.fromEntries(
        Object.entries(parts).map(([id, { href: __, ...rest }]) => [id, rest]),
      );
    }
    return { ...node, props, interactions: { click: [{ actions: [action] }] } } as NodeSpec;
  }

  const to = (key: string, transition: ScreenTransition): Action | undefined => {
    const href = go(key);
    return href === undefined ? undefined : { do: "go", href, transition };
  };
  /** The next screen pushes this one aside. */
  const forward = (key: string) =>
    to(key, { kind: "push", from: "right", duration: 300, easing: "ease-out" });
  /** It comes up from below, over this one. */
  const rise = (key: string) =>
    to(key, { kind: "slide", from: "bottom", duration: 300, easing: "ease-out" });
  const open = (key: string): Action | undefined => {
    const pageId = sheets.get(key);
    return pageId
      ? {
          do: "open",
          pageId,
          transition: { kind: "slide", from: "bottom", duration: 250, easing: "ease-out" },
        }
      : undefined;
  };

  // ── frames ──────────────────────────────────────────────────────────────────

  const screen = (children: NodeSpec[], style: StyleProps = {}): NodeSpec => ({
    type: "section",
    name: "Screen",
    style: {
      base: {
        position: "relative",
        display: "flex",
        flexDirection: "column",
        width,
        height,
        overflow: "hidden",
        backgroundColor: token("bg"),
        ...style,
      },
    },
    children,
  });

  function statusBar(ink: Ink = "text"): NodeSpec {
    const name = `Status bar (${ink})`;
    s.define(name, () =>
      s.row(
        name,
        6,
        [
          s.text("10:24", { size: 14, weight: 700, ink, style: { flexGrow: 1 } }),
          s.icon("signal", 16, ink),
          s.icon("wifi", 16, ink),
          s.icon("battery", 18, ink),
        ],
        { ...padding(14, 24), flexShrink: 0 },
      ),
    );
    return s.use(name);
  }

  const roundButton = (icon: string, aria: string, key?: string, fill: Ink = "surface") =>
    s.button("", {
      icon,
      aria,
      href: linked(key),
      fill,
      ink: s.readable(fill),
      height: 40,
      radius: 9999,
    });

  function appBar(
    title: string,
    opts: {
      back?: string;
      /** Back to wherever one came from, the way one came, and not to a fixed screen. */
      returns?: boolean;
      action?: string;
      actionKey?: string;
      actionLabel?: string;
    } = {},
  ): NodeSpec {
    return s.row(
      "App bar",
      12,
      [
        ...(opts.back
          ? [
              tap(
                roundButton("chevron-left", "Back", opts.back),
                opts.returns ? { do: "back" } : undefined,
              ),
            ]
          : []),
        s.heading(title, 1, {
          size: opts.back ? 18 : 26,
          ink: "text",
          style: { flexGrow: 1, ...(opts.back && { textAlign: "center" as const }) },
        }),
        ...(opts.action
          ? [roundButton(opts.action, opts.actionLabel ?? "Options", opts.actionKey)]
          : opts.back
            ? [s.box("Spacer", { width: 40, height: 40, flexShrink: 0 })]
            : []),
      ],
      { ...padding(6, 20), flexShrink: 0 },
    );
  }

  const body = (children: NodeSpec[], gap = 16, style: StyleProps = {}): NodeSpec =>
    s.col("Content", gap, children, {
      flexGrow: 1,
      minHeight: 0,
      overflow: "hidden",
      paddingLeft: 20,
      paddingRight: 20,
      paddingTop: 8,
      paddingBottom: 12,
      ...style,
    });

  const footer = (children: NodeSpec[]): NodeSpec =>
    s.col("Bottom actions", 10, children, {
      flexShrink: 0,
      paddingLeft: 20,
      paddingRight: 20,
      paddingTop: 12,
      paddingBottom: 28,
      alignItems: "stretch",
    });

  function tabBar(tabs: readonly TabItem[], active: string): NodeSpec {
    for (const [name, ink, weight] of [
      ["Tab", "muted", 500],
      ["Tab, current", "accent", 700],
    ] as const) {
      s.define(name, (part) =>
        s.col(
          name,
          2,
          [
            part("icon", s.icon("circle", 22, ink)),
            part(
              "label",
              s.button("Tab", {
                fill: "none",
                ink: ink === "accent" ? s.readable("surface", "accent") : ink,
                size: 12,
                weight,
                height: 24,
                padX: 4,
              }),
            ),
          ],
          { alignItems: "center", flexGrow: 1 },
        ),
      );
    }
    return s.row(
      "Tab bar",
      4,
      tabs.map((tab) => {
        const current = tab.key === active;
        const href = go(tab.key);
        return s.use(
          current ? "Tab, current" : "Tab",
          {
            icon: { assetId: s.iconId(tab.icon, current ? "accent" : "muted") },
            label: { text: tab.label, ...(href && { href }) },
          },
          { flexGrow: 1 },
        );
      }),
      {
        flexShrink: 0,
        backgroundColor: token("surface"),
        borderTopWidth: 1,
        borderTopStyle: "solid",
        borderTopColor: token("border"),
        ...padding(10, 12),
        paddingBottom: 22,
      },
    );
  }

  // ── controls ────────────────────────────────────────────────────────────────

  function primary(label: string, key?: string, placement: StyleProps = {}): NodeSpec {
    s.define("Button, primary", (part) =>
      part("button", s.button("Continue", { height: 52, size: 16 })),
    );
    const href = linked(key);
    return s.use("Button, primary", { button: { text: label, ...(href && { href }) } }, placement);
  }

  function secondary(label: string, key?: string, placement: StyleProps = {}): NodeSpec {
    s.define("Button, secondary", (part) =>
      part(
        "button",
        s.button("Cancel", { fill: "surface", ink: "text", line: "border", height: 48 }),
      ),
    );
    const href = linked(key);
    return s.use(
      "Button, secondary",
      { button: { text: label, ...(href && { href }) } },
      placement,
    );
  }

  const action = (label: string, key: string | undefined, o: ButtonOptions = {}) =>
    s.button(label, { ...o, href: linked(key) });

  function input(label: string, value: string, icon?: string): NodeSpec {
    const name = icon ? `Input, ${icon}` : "Input";
    s.define(name, (part) =>
      s.col(
        name,
        6,
        [
          part("label", s.text("Label", { size: 13, weight: 600, ink: "muted" })),
          s.row(
            "Field",
            10,
            [
              ...(icon ? [s.icon(icon, 18, "muted")] : []),
              part("value", s.text("Value", { size: 15, ink: "text" })),
            ],
            {
              backgroundColor: token("surface"),
              borderWidth: 1,
              borderStyle: "solid",
              borderColor: token("border"),
              borderRadius: Math.min(radius, 14),
              minHeight: 48,
              paddingLeft: 14,
              paddingRight: 14,
            },
          ),
        ],
        { alignItems: "stretch" },
      ),
    );
    return s.use(name, { label: { text: label }, value: { text: value } });
  }

  function listRow(data: RowData): NodeSpec {
    const name = data.value === undefined ? "List row" : "List row with value";
    s.define(name, (part) =>
      s.row(
        name,
        12,
        [
          s.box(
            "Icon tile",
            {
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 42,
              height: 42,
              flexShrink: 0,
              borderRadius: Math.min(radius, 14),
              backgroundColor: token("bg"),
            },
            [part("icon", s.icon("circle", 20, "accent"))],
          ),
          s.col(
            "Row text",
            2,
            [
              part("title", s.text("Title", { size: 15, weight: 600 })),
              part("sub", s.text("Details", { size: 13, ink: "muted" })),
            ],
            { flexGrow: 1, minWidth: 0 },
          ),
          ...(data.value === undefined
            ? [s.icon("chevron-right", 18, "muted")]
            : [part("value", s.text("0", { size: 15, weight: 700, nowrap: true }))]),
        ],
        { ...padding(10, 12), backgroundColor: token("surface"), borderRadius: radius },
      ),
    );
    return s.use(name, {
      icon: { assetId: s.iconId(data.icon, "accent") },
      title: { text: data.title },
      sub: { text: data.sub },
      ...(data.value !== undefined && { value: { text: data.value } }),
    });
  }

  const rows = (items: readonly RowData[], gap = 8): NodeSpec =>
    s.col(
      "List",
      gap,
      items.map((item) => listRow(item)),
      { alignItems: "stretch" },
    );

  function stat(label: string, value: string, delta: string, placement: StyleProps = {}): NodeSpec {
    s.define("Stat card", (part) =>
      s.card(
        "Stat card",
        [
          part("label", s.text("Label", { size: 13, ink: "muted", weight: 600 })),
          part("value", s.text("0", { size: 26, weight: 700, font: "display", nowrap: true })),
          part("delta", s.text("+0%", { size: 12, ink: "muted", weight: 600 })),
        ],
        {},
        6,
      ),
    );
    return s.use(
      "Stat card",
      { label: { text: label }, value: { text: value }, delta: { text: delta } },
      { flexGrow: 1, ...placement },
    );
  }

  /** A section label with an optional "see all" link. */
  const label = (title: string, more?: string, key?: string): NodeSpec =>
    s.row(
      "Section label",
      8,
      [
        s.heading(title, 2, { size: 17, style: { flexGrow: 1 } }),
        ...(more
          ? [
              s.button(more, {
                href: linked(key),
                fill: "none",
                ink: s.readable("bg", "accent"),
                size: 13,
                height: 24,
                padX: 0,
              }),
            ]
          : []),
      ],
      { flexShrink: 0 },
    );

  /** Filter chips; the first one is selected. */
  const chips = (names: readonly string[], selected = 0): NodeSpec =>
    s.row(
      "Chips",
      8,
      names.map((name, i) =>
        s.button(name, {
          fill: i === selected ? "text" : "surface",
          ink: i === selected ? "bg" : "text",
          height: 34,
          padX: 14,
          size: 13,
          radius: 9999,
        }),
      ),
      { flexWrap: "wrap", flexShrink: 0 },
    );

  /** A label with a switch drawn from two shapes. */
  function toggle(title: string, sub: string, on: boolean): NodeSpec {
    const name = on ? "Switch row, on" : "Switch row, off";
    s.define(name, (part) =>
      s.row(
        name,
        12,
        [
          s.col(
            "Row text",
            2,
            [
              part("title", s.text("Setting", { size: 15, weight: 600 })),
              part("sub", s.text("What it does", { size: 13, ink: "muted" })),
            ],
            { flexGrow: 1 },
          ),
          s.row(
            "Switch",
            0,
            [
              s.box("Knob", {
                width: 22,
                height: 22,
                borderRadius: 9999,
                backgroundColor: token(on ? s.readable("accent", "onAccent", 3) : "surface"),
                flexShrink: 0,
              }),
            ],
            {
              width: 46,
              height: 28,
              flexShrink: 0,
              borderRadius: 9999,
              justifyContent: on ? "flex-end" : "flex-start",
              paddingLeft: 3,
              paddingRight: 3,
              backgroundColor: token(on ? "accent" : "muted"),
            },
          ),
        ],
        { ...padding(12, 14), backgroundColor: token("surface"), borderRadius: radius },
      ),
    );
    return s.use(name, { title: { text: title }, sub: { text: sub } });
  }

  const progress = (percent: number, ink: Ink = "accent", track: Ink = "border", height = 8) =>
    s.box(
      "Progress",
      {
        display: "flex",
        width: "100%",
        height,
        borderRadius: 9999,
        backgroundColor: token(track),
        overflow: "hidden",
        flexShrink: 0,
      },
      [
        s.box("Progress fill", {
          width: `${percent}%`,
          height,
          borderRadius: 9999,
          backgroundColor: token(ink),
        }),
      ],
    );

  // ── desktop ─────────────────────────────────────────────────────────────────

  const desktop = (children: NodeSpec[]): NodeSpec => screen(children, { flexDirection: "row" });

  function sidebar(
    brand: string,
    mark: string,
    items: readonly TabItem[],
    active: string,
    [who, role]: readonly [string, string] = ["Noor Haddad", "Operations"],
  ): NodeSpec {
    const compact = width < 1280;
    for (const [name, fill, ink] of [
      ["Menu item", "surface", "muted"],
      ["Menu item, current", "bg", "text"],
    ] as const) {
      s.define(name, (part) =>
        s.row(
          name,
          10,
          [
            part("icon", s.icon("circle", 18, ink === "text" ? "accent" : "muted")),
            part(
              "label",
              s.button("Item", {
                fill: "none",
                ink,
                size: 14,
                height: 40,
                padX: 0,
                weight: ink === "text" ? 700 : 500,
                style: { justifyContent: "flex-start", flexGrow: 1 },
              }),
            ),
          ],
          {
            backgroundColor: token(fill),
            borderRadius: Math.min(radius, 10),
            paddingLeft: 12,
            paddingRight: 12,
          },
        ),
      );
    }
    return s.col(
      "Sidebar",
      4,
      [
        s.row(
          "Brand",
          10,
          [
            s.badge(mark, 34, "accent", s.readable("accent", "onAccent", 3), 10),
            s.text(brand, { size: 16, weight: 700, font: "display" }),
          ],
          { paddingBottom: 24, paddingLeft: 8 },
        ),
        ...items.map((item) => {
          const current = item.key === active;
          const href = go(item.key);
          return s.use(current ? "Menu item, current" : "Menu item", {
            icon: { assetId: s.iconId(item.icon, current ? "accent" : "muted") },
            label: { text: item.label, ...(href && { href }) },
          });
        }),
        s.box("Spacer", { flexGrow: 1 }),
        s.row(
          "Account",
          10,
          [
            s.badge("user-round", 36, "bg", "accent", 9999),
            s.col("Who", 0, [
              s.text(who, { size: 13, weight: 700 }),
              s.text(role, { size: 12, ink: "muted" }),
            ]),
          ],
          { paddingLeft: 8 },
        ),
      ],
      {
        width: compact ? 200 : 240,
        flexShrink: 0,
        backgroundColor: token("surface"),
        borderRightWidth: 1,
        borderRightStyle: "solid",
        borderRightColor: token("border"),
        ...padding(24, 16),
        alignItems: "stretch",
      },
    );
  }

  const topbar = (title: string, sub: string, actions: NodeSpec[] = []): NodeSpec =>
    s.row(
      "Top bar",
      12,
      [
        s.col(
          "Title",
          2,
          [s.heading(title, 1, { size: 24 }), s.text(sub, { size: 14, ink: "muted" })],
          { flexGrow: 1 },
        ),
        ...actions,
      ],
      { flexShrink: 0 },
    );

  const main = (children: NodeSpec[], gap = 20): NodeSpec =>
    s.col("Main", gap, children, {
      flexGrow: 1,
      minWidth: 0,
      minHeight: 0,
      overflow: "hidden",
      ...padding(28, 32),
      alignItems: "stretch",
    });

  /** A data table: a header row and one component instance per record. */
  function table(
    name: string,
    columns: readonly string[],
    records: readonly (readonly string[])[],
  ): NodeSpec {
    const rowName = `${name} row`;
    const cell = (i: number): StyleProps =>
      i === 0
        ? { flexGrow: 1, flexShrink: 1, width: "28%" }
        : { width: `${Math.floor(68 / Math.max(1, columns.length - 1))}%`, flexShrink: 0 };
    s.define(rowName, (part) =>
      s.row(
        rowName,
        12,
        columns.map((_, i) =>
          part(
            `c${i}`,
            s.text("Value", {
              size: 14,
              weight: i === 0 ? 700 : 400,
              ink: i === 0 ? "text" : "muted",
              style: cell(i),
            }),
          ),
        ),
        {
          ...padding(13, 16),
          borderTopWidth: 1,
          borderTopStyle: "solid",
          borderTopColor: token("border"),
        },
      ),
    );
    return s.card(
      name,
      [
        s.row(
          "Table header",
          12,
          columns.map((c, i) =>
            s.text(c, {
              size: 12,
              weight: 700,
              ink: "muted",
              upper: true,
              ls: 0.06,
              style: cell(i),
            }),
          ),
          padding(12, 16),
        ),
        ...records.map((record) =>
          s.use(rowName, Object.fromEntries(record.map((v, i) => [`c${i}`, { text: v }]))),
        ),
      ],
      { ...padding(0), alignItems: "stretch", overflow: "hidden", flexShrink: 0 },
      0,
    );
  }

  return {
    s,
    width,
    height,
    radius,
    go,
    tap,
    forward,
    rise,
    open,
    screen,
    statusBar,
    appBar,
    roundButton,
    body,
    footer,
    tabBar,
    primary,
    secondary,
    action,
    input,
    listRow,
    rows,
    stat,
    label,
    chips,
    toggle,
    progress,
    desktop,
    sidebar,
    topbar,
    main,
    table,
  };
}

export type Ui = ReturnType<typeof createUi>;
export type Screens = Record<string, (u: Ui) => NodeSpec>;
