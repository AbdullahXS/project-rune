import { avatar } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Screens, TabItem, Ui } from "./kit.ts";

const MENU: TabItem[] = [
  { icon: "users", label: "Contacts", key: "contacts" },
  { icon: "user-round", label: "Contact", key: "contact" },
  { icon: "layout-grid", label: "Pipeline", key: "pipeline" },
  { icon: "list-checks", label: "Tasks", key: "tasks" },
];

const frame = (u: Ui, active: string, content: ReturnType<Ui["main"]>) =>
  u.desktop([u.sidebar("Dunnock", "briefcase", MENU, active, ["Rafael Okafor", "Sales"]), content]);

const button = (u: Ui, label: string, icon: string, primary = false, key?: string) =>
  u.action(label, key, {
    icon,
    height: 40,
    size: 14,
    ...(primary ? {} : { fill: "surface", ink: "text", line: "border" }),
  });

/** A card on the deal board. */
function deal(u: Ui, company: string, value: string, owner: string) {
  const { s } = u;
  s.define("Deal card", (part) =>
    s.card(
      "Deal card",
      [
        part("company", s.text("Company", { size: 14, weight: 700 })),
        part("value", s.text("€0", { size: 20, weight: 700, font: "display" })),
        part("owner", s.text("Owner", { size: 12, ink: "muted" })),
      ],
      {},
      4,
    ),
  );
  return s.use("Deal card", {
    company: { text: company },
    value: { text: value },
    owner: { text: owner },
  });
}

/** What is to do, for whom, until when, and whether it is done. */
const TASKS: readonly [string, readonly [string, string, string, boolean][]][] = [
  [
    "Today",
    [
      ["Call Jonah back about the invoice", "Brindlecote Dental", "Done", true],
      ["Send Gurnard the contract", "Gurnard Logistics", "16:00", false],
      ["Read the security questions once more", "Sorbus Health", "17:30", false],
    ],
  ],
  [
    "Tomorrow",
    [
      ["Sample data for the demo", "Halden Rail", "10:00", true],
      ["Demo with Henrik and two engineers", "Halden Rail", "14:00", false],
      ["Ask Mei for a reference", "Brackenhob", "Any time", false],
    ],
  ],
  [
    "By Friday",
    [
      ["Quote for eleven hotels", "Ostlerby Hotels", "Thursday", false],
      ["Merge the two Windlebeck records", "Windlebeck", "Done", true],
      ["Forecast for the first quarter", "Ours", "Friday", false],
    ],
  ],
];

export const crm: Screens = {
  contacts: (u) =>
    frame(
      u,
      "contacts",
      u.main([
        u.topbar("Contacts", "248 people at 96 companies", [
          button(u, "Import", "upload"),
          button(u, "New contact", "plus", true, "contact"),
        ]),
        u.chips(["Everyone", "Customers", "Leads", "Partners"]),
        u.table(
          "Contacts",
          ["Name", "Company", "Stage", "Last contact", "Owner"],
          [
            ["Priya Nair", "Gurnard Logistics", "Customer", "Today", "R. Okafor"],
            ["Jonah Weiss", "Brindlecote Dental", "Customer", "Yesterday", "M. Silva"],
            ["Sara Lindgren", "Velanda Studio", "Lead", "18 Dec", "J. Novak"],
            ["Diego Ramos", "Sallowfield Farms", "Trial", "17 Dec", "A. Haas"],
            ["Mei Tanaka", "Brackenhob", "Customer", "15 Dec", "T. Mori"],
            ["Ola Nowak", "Tansy Hill School", "Partner", "12 Dec", "F. Iqbal"],
            ["Felix Braun", "Mosswood Press", "Lead", "9 Dec", "E. Laurent"],
            ["Amal Farouk", "Sorbus Health", "Customer", "4 Dec", "R. Okafor"],
            ["Henrik Solum", "Halden Rail", "Lead", "3 Dec", "T. Mori"],
            ["Lucille Ostler", "Ostlerby Hotels", "Lead", "2 Dec", "J. Novak"],
            ["Tariq Bensaid", "Windlebeck", "Trial", "28 Nov", "A. Haas"],
            ["Greta Holm", "Turnipson Foods", "Lead", "26 Nov", "M. Silva"],
          ],
        ),
      ]),
    ),
  contact: (u) => {
    const { s } = u;
    return frame(
      u,
      "contact",
      u.main([
        u.topbar("Priya Nair", "Operations director at Gurnard Logistics", [
          button(u, "Back to contacts", "arrow-left", false, "contacts"),
          button(u, "Send email", "mail", true),
        ]),
        s.row(
          "Record",
          20,
          [
            s.card(
              "Profile",
              [
                s.vec(avatar(3), 88, 88),
                u.input("Email", "priya@gurnard.example", "mail"),
                u.input("Phone", "+49 30 23125 188", "phone"),
                u.input("City", "Rotterdam", "map-pin"),
              ],
              { width: 320, flexShrink: 0, alignItems: "stretch" },
              14,
            ),
            s.col(
              "History",
              16,
              [
                s.row("Figures", 16, [
                  u.stat("Open deals", "€42,800", "2 deals"),
                  u.stat("Lifetime", "€118,200", "since 2023"),
                  u.stat("Health", "Good", "used daily"),
                ]),
                u.label("Activity"),
                u.rows([
                  {
                    icon: "phone",
                    title: "Call about the renewal",
                    sub: "Today, 09:30 · R. Okafor",
                  },
                  { icon: "mail", title: "Sent the updated quote", sub: "18 December" },
                  { icon: "calendar", title: "Quarterly review", sub: "2 December · 45 minutes" },
                  { icon: "pencil", title: "Note: wants an EU data region", sub: "28 November" },
                ]),
              ],
              { flexGrow: 1, alignItems: "stretch", minWidth: 0 },
            ),
          ],
          { alignItems: "flex-start", flexShrink: 0 },
        ),
        u.table(
          "Deals",
          ["Deal", "Value", "Stage", "Closes", "Owner"],
          [
            ["Tracking for the Rotterdam depot", "€31,000", "Proposal", "16 January", "R. Okafor"],
            ["Twelve more seats", "€11,800", "Negotiation", "9 January", "M. Silva"],
            ["Renewal 2025", "€38,400", "Won", "4 February 2025", "R. Okafor"],
          ],
        ),
      ]),
    );
  },
  pipeline: (u) => {
    const { s } = u;
    const stages: [string, string, [string, string, string][]][] = [
      [
        "Qualified",
        "€67.7k",
        [
          ["Sorbus Health", "€12,400", "R. Okafor"],
          ["Turnipson Foods", "€9,800", "M. Silva"],
          ["Halden Rail", "€14,000", "T. Mori"],
          ["Fennickby Tools", "€22,300", "A. Haas"],
          ["Larkmoss Clinic", "€9,200", "R. Okafor"],
        ],
      ],
      [
        "Proposal",
        "€85.5k",
        [
          ["Gurnard Logistics", "€31,000", "R. Okafor"],
          ["Ostlerby Hotels", "€27,200", "J. Novak"],
          ["Pellworthy Glass", "€15,800", "E. Laurent"],
          ["Mosswood Press", "€11,500", "E. Laurent"],
        ],
      ],
      [
        "Negotiation",
        "€76.1k",
        [
          ["Tansy Hill School", "€18,500", "F. Iqbal"],
          ["Windlebeck", "€25,900", "A. Haas"],
          ["Quillbarrow", "€31,700", "M. Silva"],
        ],
      ],
      [
        "Won",
        "€89.2k",
        [
          ["Brackenhob", "€40,100", "T. Mori"],
          ["Velanda Studio", "€11,800", "J. Novak"],
          ["Brindlecote Dental", "€20,300", "M. Silva"],
          ["Sallowfield Farms", "€17,000", "A. Haas"],
        ],
      ],
    ];
    return frame(
      u,
      "pipeline",
      u.main([
        u.topbar("Pipeline", "Closing this quarter: €318,500", [
          button(u, "Filter", "list-filter"),
          button(u, "New deal", "plus", true),
        ]),
        s.grid(
          "Board",
          4,
          16,
          stages.map(([stage, total, deals]) =>
            s.col(
              stage,
              10,
              [
                s.row("Stage head", 8, [
                  s.heading(stage, 2, { size: 15, style: { flexGrow: 1 } }),
                  s.text(total, { size: 13, weight: 700, ink: "muted" }),
                ]),
                u.progress(
                  stage === "Won"
                    ? 100
                    : stage === "Negotiation"
                      ? 72
                      : stage === "Proposal"
                        ? 48
                        : 24,
                  "accent",
                  "border",
                  4,
                ),
                ...deals.map(([c, v, o]) => deal(u, c, v, o)),
              ],
              { alignItems: "stretch", minWidth: 0 },
            ),
          ),
          { alignItems: "flex-start" },
        ),
      ]),
    );
  },
  tasks: (u) => {
    const { s } = u;
    const task = ([what, who, due, done]: (typeof TASKS)[number][1][number], i: number) =>
      s.row(
        what,
        14,
        [
          s.box(
            done ? "Done" : "To do",
            {
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 22,
              height: 22,
              flexShrink: 0,
              borderRadius: 9999,
              borderWidth: 2,
              borderStyle: "solid",
              borderColor: token(done ? "accent" : "muted"),
              ...(done && { backgroundColor: token("accent") }),
            },
            done ? [s.icon("check", 14, "bg")] : [],
          ),
          s.text(what, {
            size: 15,
            weight: 600,
            ink: done ? "muted" : "text",
            style: { flexGrow: 1, ...(done && { textDecoration: "line-through" as const }) },
          }),
          s.text(who, { size: 14, ink: "muted", style: { width: 170, flexShrink: 0 } }),
          s.text(due, { size: 14, ink: "muted", style: { width: 90, flexShrink: 0 } }),
        ],
        {
          ...padding(13, 0),
          ...(i > 0 && {
            borderTopWidth: 1,
            borderTopStyle: "solid" as const,
            borderTopColor: token("border"),
          }),
        },
      );
    const all = TASKS.flatMap(([, list]) => list);
    const done = all.filter((t) => t[3]).length;
    return frame(
      u,
      "tasks",
      u.main([
        u.topbar("Tasks", `${all.length - done} left this week`, [
          button(u, "New task", "plus", true),
        ]),
        s.row(
          "Week",
          20,
          [
            s.text(`${done} of ${all.length}`, { size: 36, weight: 700, font: "display" }),
            s.box("How far", { flexGrow: 1 }, [
              u.progress(Math.round((done / all.length) * 100), "accent", "border", 12),
            ]),
          ],
          { flexShrink: 0 },
        ),
        ...TASKS.map(([day, list]) =>
          s.col(day, 8, [
            u.label(day),
            s.card(day, list.map(task), { ...padding(4, 20), alignItems: "stretch" }, 0),
          ]),
        ),
      ]),
    );
  },
};
