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
  u.desktop([u.sidebar("Kestrel", "briefcase", MENU, active), content]);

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
            ["Priya Nair", "Bluefin Logistics", "Customer", "Today", "R. Okafor"],
            ["Jonah Weiss", "Oakridge Dental", "Customer", "Yesterday", "M. Silva"],
            ["Sara Lindgren", "Paloma Studio", "Lead", "18 Dec", "J. Novak"],
            ["Diego Ramos", "Verdant Farms", "Trial", "17 Dec", "A. Haas"],
            ["Mei Tanaka", "Cinder & Co", "Customer", "15 Dec", "T. Mori"],
            ["Ola Nowak", "Larkspur School", "Partner", "12 Dec", "F. Iqbal"],
            ["Felix Braun", "Mosswood Press", "Lead", "9 Dec", "E. Laurent"],
            ["Amal Farouk", "Juniper Health", "Customer", "4 Dec", "R. Okafor"],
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
        u.topbar("Priya Nair", "Operations director at Bluefin Logistics", [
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
                u.input("Email", "priya@bluefin.example", "mail"),
                u.input("Phone", "+31 20 555 0188", "phone"),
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
          { alignItems: "flex-start" },
        ),
      ]),
    );
  },
  pipeline: (u) => {
    const { s } = u;
    const stages: [string, string, [string, string, string][]][] = [
      [
        "Qualified",
        "€36k",
        [
          ["Juniper Health", "€12,400", "R. Okafor"],
          ["Fable Foods", "€9,800", "M. Silva"],
          ["Halden Rail", "€14,000", "T. Mori"],
        ],
      ],
      [
        "Proposal",
        "€58k",
        [
          ["Bluefin Logistics", "€31,000", "R. Okafor"],
          ["Sable Hotels", "€27,200", "J. Novak"],
        ],
      ],
      [
        "Negotiation",
        "€44k",
        [
          ["Larkspur School", "€18,500", "F. Iqbal"],
          ["Northwind", "€25,900", "A. Haas"],
        ],
      ],
      [
        "Won",
        "€72k",
        [
          ["Cinder & Co", "€40,100", "T. Mori"],
          ["Paloma Studio", "€11,800", "J. Novak"],
          ["Oakridge Dental", "€20,300", "M. Silva"],
        ],
      ],
    ];
    return frame(
      u,
      "pipeline",
      u.main([
        u.topbar("Pipeline", "Closing this quarter: €210,000", [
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
    return frame(
      u,
      "tasks",
      u.main([
        u.topbar("Tasks", "6 due this week", [button(u, "New task", "plus", true)]),
        s.row(
          "Task columns",
          20,
          [
            s.col(
              "Today",
              8,
              [
                u.label("Today"),
                u.toggle("Send Bluefin the contract", "Before 16:00 · High", false),
                u.toggle("Call Jonah back", "Billing question", true),
                u.toggle("Prepare demo data", "For Friday", false),
              ],
              { flexGrow: 1, alignItems: "stretch" },
            ),
            s.col(
              "Later",
              8,
              [
                u.label("Later this week"),
                u.toggle("Renewal forecast", "Due Wednesday", false),
                u.toggle("Clean up duplicate leads", "Due Thursday", false),
                u.toggle("Plan January outreach", "Due Friday", false),
              ],
              { flexGrow: 1, alignItems: "stretch" },
            ),
            s.col(
              "Week",
              14,
              [
                s.text("This week", { size: 13, ink: "muted", weight: 600 }),
                s.text("4 of 10", { size: 36, weight: 700, font: "display" }),
                u.progress(40),
                s.text("Finished tasks count toward the team goal.", { size: 13, ink: "muted" }),
              ],
              {
                width: 260,
                flexShrink: 0,
                ...padding(20),
                borderRadius: u.radius,
                backgroundColor: token("surface"),
              },
            ),
          ],
          { alignItems: "flex-start" },
        ),
      ]),
    );
  },
};
