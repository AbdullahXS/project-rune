import type { NodeSpec } from "@rune/document";
import { partsFor, type Tools } from "../block-kit.ts";
import { leaves } from "./marks.ts";

const part = partsFor("document");

const address = (t: Tools, title: string, lines: string[]): NodeSpec =>
  t.col(title, 2, [
    t.text(title, 13, "muted"),
    t.strong(lines[0] ?? "", 16),
    ...lines.slice(1).map((line) => t.text(line, 15)),
  ]);

const task = (t: Tools, words: string, done: boolean): NodeSpec =>
  t.row(words, 12, [
    done
      ? t.tile("Done", 24, "accent", [t.icon("check", 16, "onAccent")], { borderRadius: t.n(5) })
      : t.tile("Open", 24, "bg", [], { borderRadius: t.n(5), ...t.line("muted", 2) }),
    t.text(words, 17, done ? "muted" : "text"),
  ]);

/** A line of a table; `shares` are the widths of its columns. */
const record = (t: Tools, name: string, shares: number[], cells: NodeSpec[]): NodeSpec =>
  t.box(
    name,
    { display: "grid", gridTemplateColumns: shares.map((fr) => ({ fr })), gap: t.n(12) },
    cells,
  );

const right = { textAlign: "right", whiteSpace: "nowrap" } as const;

export const DOCUMENT_PARTS = [
  part("Headers", "doc-letterhead", "Letterhead", [560, 65], "company top address logo", (t) =>
    t.root("Letterhead", 560, { gap: t.n(18) }, [
      t.row(
        "Top",
        20,
        [
          t.row("Brand", 12, [t.vector(leaves(), 44), t.strong("Fernhill", 28)]),
          t.col("Address", 0, [
            t.text("14 Mill Lane, 2031 Harbour Town", 13, "muted", { textAlign: "right" }),
            t.text("hello@example.com, 555 0142", 13, "muted", { textAlign: "right" }),
          ]),
        ],
        { justifyContent: "space-between" },
      ),
      t.rule("accent", 3),
    ]),
  ),
  part("Details", "doc-address", "Address block", [480, 112], "letter sender recipient date", (t) =>
    t.root("Address block", 480, {}, [
      t.grid("Addresses", 2, 24, [
        address(t, "To", [
          "Rosa Lindqvist",
          "Lindqvist Boats",
          "3 Quay Street",
          "2030 Harbour Town",
        ]),
        address(t, "From", ["Fernhill", "14 Mill Lane", "2031 Harbour Town", "12 March 2026"]),
      ]),
    ]),
  ),
  part("Tables", "doc-invoice", "Invoice lines", [560, 228], "bill total tax amount", (t) => {
    const shares = [5, 1.2, 2, 2];
    const head = (words: string, style = {}) => t.strong(words, 13, "muted", style);
    const item = (name: string, count: string, price: string, sum: string) =>
      record(t, name, shares, [
        t.text(name, 16),
        t.text(count, 16, "text", right),
        t.text(price, 16, "text", right),
        t.text(sum, 16, "text", right),
      ]);
    const total = (label: string, sum: string) =>
      t.pair(t.text(label, 16, "muted"), t.text(sum, 16));
    return t.root("Invoice lines", 560, {}, [
      record(t, "Head", shares, [
        head("Item"),
        head("No.", right),
        head("Price", right),
        head("Sum", right),
      ]),
      t.rule("text", 2),
      item("Oak shelves", "4", "€120.00", "€480.00"),
      t.rule(),
      item("Fitting, per hour", "3", "€45.00", "€135.00"),
      t.rule("text", 1),
      t.col(
        "Totals",
        8,
        [
          total("Before tax", "€615.00"),
          total("Tax 20%", "€123.00"),
          t.pair(t.strong("To pay", 20), t.strong("€738.00", 20)),
        ],
        { width: "50%", alignSelf: "flex-end" },
      ),
    ]);
  }),
  part(
    "Details",
    "doc-signatures",
    "Signature lines",
    [520, 102],
    "sign contract agree name",
    (t) => {
      const signer = (name: string, role: string) =>
        t.col(name, 6, [
          t.box("Space to sign", { height: t.n(48) }),
          t.rule("text", 1),
          t.col("Signer", 0, [t.strong(name, 15), t.text(role, 14, "muted")]),
        ]);
      return t.root("Signature lines", 520, {}, [
        t.grid("Signers", 2, 40, [
          signer("Rosa Lindqvist", "For the client, place and date"),
          signer("Jonas Weber", "For Fernhill, place and date"),
        ]),
      ]);
    },
  ),
  part("Callouts", "doc-summary", "Summary box", [520, 129], "abstract short key message", (t) =>
    t.root(
      "Summary box",
      520,
      {
        ...t.pad(22, 24),
        gap: t.n(8),
        backgroundColor: t.fill("surface"),
        borderTopWidth: t.n(4),
        borderTopStyle: "solid",
        borderTopColor: t.fill("accent"),
      },
      [
        t.strong("In short", 22),
        t.text(
          "The new shelves paid for themselves in five months. We suggest the same for the other two rooms before autumn.",
          17,
        ),
      ],
    ),
  ),
  part(
    "Details",
    "doc-figures",
    "Key figures",
    [520, 68],
    "numbers results facts metrics",
    (t) =>
      t.root("Key figures", 520, {}, [
        t.grid(
          "Figures",
          3,
          20,
          (
            [
              ["1,284", "things mended"],
              ["71%", "work again"],
              ["41", "helpers"],
            ] as const
          ).map(([value, label]) =>
            t.col(
              label,
              4,
              [t.strong(value, 42, "text", { lineHeight: 1 }), t.text(label, 16, "muted")],
              {
                paddingLeft: t.n(16),
                borderLeftWidth: t.n(3),
                borderLeftStyle: "solid",
                borderLeftColor: t.fill("accent"),
              },
            ),
          ),
        ),
      ]),
    ["presentation"],
  ),
  part("Notes", "doc-footnote", "Footnote", [480, 52], "reference source note page", (t) =>
    t.root("Footnote", 480, {}, [
      t.box("Short rule", { width: "30%", height: t.n(1), backgroundColor: t.fill("text") }),
      t.row(
        "Note",
        8,
        [
          t.strong("1", 12),
          t.text(
            "Counted from April to March. Repairs that failed twice are counted once.",
            14,
            "muted",
          ),
        ],
        { alignItems: "flex-start" },
      ),
    ]),
  ),
  part("Lists", "doc-checklist", "Checklist", [360, 133], "tasks to do tick done", (t) =>
    t.root("Checklist", 360, {}, [
      t.strong("Before we start", 22),
      task(t, "Measure the room", true),
      task(t, "Choose the wood", true),
      task(t, "Agree on a day", false),
    ]),
  ),
  part("Tables", "doc-approval", "Approval table", [560, 193], "sign off review versions", (t) => {
    const shares = [3, 3, 2, 2];
    const rows = [
      ["Name", "Role", "Date", "Decision"],
      ["Rosa Lindqvist", "Client", "12 March", "Agreed"],
      ["Jonas Weber", "Workshop", "13 March", "Agreed"],
      ["Aiko Mori", "Safety", "", "Open"],
    ];
    return t.root(
      "Approval table",
      560,
      { gap: 0, ...t.line() },
      rows.map((cells, i) =>
        t.box(
          i ? `Record ${i}` : "Head",
          {
            display: "grid",
            gridTemplateColumns: shares.map((fr) => ({ fr })),
            gap: t.n(12),
            ...t.pad(13, 16),
            ...(i
              ? {
                  borderTopWidth: t.n(1),
                  borderTopStyle: "solid",
                  borderTopColor: t.fill("border"),
                }
              : { backgroundColor: t.fill("surface") }),
          },
          cells.map((cell, k) =>
            i === 0 || k === 3 ? t.strong(cell, 15) : t.text(cell || "…", 15),
          ),
        ),
      ),
    );
  }),
  part("Details", "doc-payment", "Payment details", [420, 167], "invoice bank due reference", (t) =>
    t.root("Payment details", 420, {}, [
      t.strong("How to pay", 22),
      ...(
        [
          ["Pay by", "11 April 2026"],
          ["Account name", "Fernhill"],
          ["Reference", "Invoice 0412"],
        ] as const
      ).flatMap(([label, value]) => [
        t.rule(),
        t.pair(t.text(label, 16, "muted"), t.strong(value, 16)),
      ]),
    ]),
  ),
];
