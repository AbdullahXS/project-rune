import { barChart, donut, lineChart } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Screens, TabItem, Ui } from "./kit.ts";

const NAV: TabItem[] = [
  { icon: "layout-dashboard", label: "Overview", key: "overview" },
  { icon: "chart-column", label: "Reports", key: "reports" },
  { icon: "users", label: "Customers", key: "customers" },
  { icon: "credit-card", label: "Billing", key: "billing" },
];

const bar = (u: Ui, active: string) => u.sidebar("Azimund", "activity", NAV, active);

const panel = (
  u: Ui,
  title: string,
  note: string,
  children: ReturnType<Ui["s"]["vec"]>[],
  grow = 1,
) =>
  u.s.card(
    title,
    [
      u.s.col("Panel head", 2, [
        u.s.heading(title, 2, { size: 16 }),
        u.s.text(note, { size: 13, ink: "muted" }),
      ]),
      ...children,
    ],
    {
      flexGrow: grow,
      flexShrink: 1,
      width: `${grow * 33}%`,
      alignItems: "stretch",
      ...padding(20),
    },
    16,
  );

const legend = (u: Ui, items: readonly (readonly [string, string, "accent" | "pop" | "text"])[]) =>
  u.s.col(
    "Legend",
    8,
    items.map(([name, share, ink]) =>
      u.s.row("Legend row", 8, [
        u.s.box("Key", {
          width: 10,
          height: 10,
          borderRadius: 3,
          backgroundColor: token(ink),
          flexShrink: 0,
        }),
        u.s.text(name, { size: 13, style: { flexGrow: 1 } }),
        u.s.text(share, { size: 13, weight: 700 }),
      ]),
    ),
    { alignItems: "stretch" },
  );

export const analytics: Screens = {
  overview: (u) => {
    const { s } = u;
    return u.desktop([
      bar(u, "overview"),
      u.main([
        u.topbar("Overview", "1 to 22 December, compared with November", [
          u.action("Export", undefined, {
            fill: "surface",
            ink: "text",
            line: "border",
            icon: "download",
            height: 40,
          }),
          u.action("New report", "reports", { icon: "plus", height: 40 }),
        ]),
        s.row(
          "Metrics",
          16,
          [
            u.stat("Monthly revenue", "€48,210", "+12.4% on November"),
            u.stat("Active accounts", "1,284", "+86 this month"),
            u.stat("Churn", "1.8%", "0.3 points lower"),
            u.stat("Support reply", "14 min", "6 min faster"),
          ],
          { alignItems: "stretch", flexShrink: 0 },
        ),
        s.row(
          "Charts",
          16,
          [
            panel(
              u,
              "Revenue",
              "Thousands of euros per month",
              [s.vec(lineChart([22, 26, 24, 31, 35, 33, 41, 48], 640, 230), "100%", 230)],
              2,
            ),
            panel(u, "Plans", "Share of revenue", [
              s.col(
                "Plan split",
                16,
                [
                  s.vec(donut([54, 30, 16]), 150, 150),
                  legend(u, [
                    ["Team", "54%", "accent"],
                    ["Business", "30%", "pop"],
                    ["Starter", "16%", "text"],
                  ]),
                ],
                { alignItems: "center" },
              ),
            ]),
          ],
          { alignItems: "stretch", flexShrink: 0 },
        ),
        u.table(
          "Recent invoices",
          ["Customer", "Plan", "Amount", "Status"],
          [
            ["Gurnard Logistics", "Business", "€2,400", "Paid"],
            ["Brindlecote Dental", "Team", "€320", "Paid"],
            ["Velanda Studio", "Team", "€288", "Due 28 Dec"],
            ["Sallowfield Farms", "Starter", "€0", "Trial"],
          ],
        ),
      ]),
    ]);
  },
  reports: (u) => {
    const { s } = u;
    return u.desktop([
      bar(u, "reports"),
      u.main([
        u.topbar("Reports", "Where new accounts come from and how they behave", [
          u.action("Schedule", undefined, {
            fill: "surface",
            ink: "text",
            line: "border",
            icon: "calendar",
            height: 40,
          }),
        ]),
        u.chips(["Acquisition", "Retention", "Usage", "Revenue"]),
        s.row(
          "Charts",
          16,
          [
            panel(
              u,
              "Sign-ups by week",
              "Last twelve weeks",
              [
                s.vec(
                  barChart([31, 38, 34, 45, 41, 52, 49, 58, 55, 63, 60, 72], 11, 640, 240),
                  "100%",
                  240,
                ),
              ],
              2,
            ),
            panel(u, "Channels", "Share of sign-ups", [
              s.col(
                "Channel split",
                16,
                [
                  s.vec(donut([44, 33, 23]), 150, 150),
                  legend(u, [
                    ["Search", "44%", "accent"],
                    ["Referral", "33%", "pop"],
                    ["Direct", "23%", "text"],
                  ]),
                ],
                { alignItems: "center" },
              ),
            ]),
          ],
          { alignItems: "stretch", flexShrink: 0 },
        ),
        u.table(
          "Campaigns",
          ["Campaign", "Visits", "Sign-ups", "Rate"],
          [
            ["Winter checklist", "8,420", "512", "6.1%"],
            ["Partner webinar", "2,108", "241", "11.4%"],
            ["Comparison guide", "5,336", "287", "5.4%"],
            ["Product newsletter", "3,910", "164", "4.2%"],
          ],
        ),
      ]),
    ]);
  },
  customers: (u) => {
    const { s } = u;
    return u.desktop([
      bar(u, "customers"),
      u.main([
        u.topbar("Customers", "1,284 accounts", [
          u.action("Filter", undefined, {
            fill: "surface",
            ink: "text",
            line: "border",
            icon: "list-filter",
            height: 40,
          }),
          u.action("Add customer", undefined, { icon: "plus", height: 40 }),
        ]),
        s.row(
          "Metrics",
          16,
          [
            u.stat("Healthy", "1,106", "86% of accounts"),
            u.stat("Needs attention", "132", "No login in 14 days"),
            u.stat("At risk", "46", "Payment or usage problem"),
          ],
          { alignItems: "stretch", flexShrink: 0 },
        ),
        u.table(
          "Accounts",
          ["Name", "Owner", "Seats", "Plan", "Health"],
          [
            ["Gurnard Logistics", "R. Okafor", "48", "Business", "Healthy"],
            ["Brindlecote Dental", "M. Silva", "12", "Team", "Healthy"],
            ["Velanda Studio", "J. Novak", "9", "Team", "Attention"],
            ["Sallowfield Farms", "A. Haas", "3", "Starter", "Trial"],
            ["Brackenhob", "T. Mori", "21", "Team", "Healthy"],
            ["Tansy Hill School", "P. Iqbal", "64", "Business", "Healthy"],
            ["Mosswood Press", "E. Laurent", "7", "Team", "At risk"],
          ],
        ),
      ]),
    ]);
  },
  billing: (u) => {
    const { s } = u;
    return u.desktop([
      bar(u, "billing"),
      u.main([
        u.topbar("Billing", "Your plan, payment method and invoices"),
        s.row(
          "Plan cards",
          16,
          [
            s.card(
              "Current plan",
              [
                s.text("Current plan", { size: 13, weight: 600, ink: "muted" }),
                s.heading("Team, €24 per seat", 2, { size: 22 }),
                s.text("18 of 25 seats in use", { size: 14, ink: "muted" }),
                u.progress(72),
                u.primary("Change plan"),
              ],
              { flexGrow: 1, width: "50%", alignItems: "stretch", ...padding(24) },
              14,
            ),
            s.card(
              "Payment method",
              [
                s.text("Payment method", { size: 13, weight: 600, ink: "muted" }),
                u.listRow({ icon: "credit-card", title: "Card ending 4021", sub: "Expires 09/28" }),
                u.input("Billing email", "accounts@example.com", "mail"),
                u.secondary("Update details"),
              ],
              { flexGrow: 1, width: "50%", alignItems: "stretch", ...padding(24) },
              14,
            ),
          ],
          { alignItems: "stretch", flexShrink: 0 },
        ),
        u.table(
          "Invoices",
          ["Invoice", "Date", "Amount", "Status"],
          [
            ["AZ-2041", "1 December", "€432", "Paid"],
            ["AZ-1987", "1 November", "€432", "Paid"],
            ["AZ-1921", "1 October", "€408", "Paid"],
            ["AZ-1860", "1 September", "€408", "Paid"],
            ["AZ-1802", "1 August", "€360", "Paid"],
            ["AZ-1744", "1 July", "€360", "Paid"],
            ["AZ-1691", "1 June", "€336", "Paid"],
            ["AZ-1633", "1 May", "€336", "Paid"],
          ],
        ),
      ]),
    ]);
  },
};
