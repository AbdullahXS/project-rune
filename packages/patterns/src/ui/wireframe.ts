/** Low-fidelity screens: outlines, bars and crossed image boxes, so layout is judged first. */
import type { NodeSpec } from "@rune/document";
import { wireImage } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Screens, TabItem, Ui } from "./kit.ts";

const TABS: TabItem[] = [
  { icon: "house", label: "Feed", key: "feed" },
  { icon: "square-pen", label: "New", key: "form" },
  { icon: "user-round", label: "Account", key: "account" },
];

/** A grey bar standing in for a line of copy. */
const bar = (u: Ui, width: string, height = 10): NodeSpec =>
  u.s.box("Text line", {
    width,
    height,
    borderRadius: 4,
    backgroundColor: token("border"),
    flexShrink: 0,
  });

const outline = (u: Ui, name: string, children: NodeSpec[], gap = 8): NodeSpec =>
  u.s.col(name, gap, children, {
    ...padding(12),
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: token("muted"),
    borderRadius: u.radius,
    flexShrink: 0,
    alignItems: "stretch",
  });

const picture = (u: Ui, height: number) => u.s.vec(wireImage(), "100%", height);

const post = (u: Ui, height: number) =>
  outline(u, "Card", [
    picture(u, height),
    u.action("Card title", "detail", {
      fill: "none",
      ink: "text",
      height: 24,
      padX: 0,
      style: { justifyContent: "flex-start" },
    }),
    bar(u, "90%"),
    bar(u, "60%"),
  ]);

export const wireframe: Screens = {
  splash: (u) =>
    u.screen([
      u.statusBar(),
      u.body([
        u.s.col(
          "Logo block",
          16,
          [
            u.s.badge("square", 96, "surface", "muted"),
            u.s.heading("Product name", 1, { size: 26, align: "center" }),
            bar(u, "60%"),
            bar(u, "44%"),
          ],
          {
            alignItems: "center",
            paddingTop: 200,
          },
        ),
      ]),
      u.footer([u.primary("Continue", "feed")]),
    ]),
  feed: (u) =>
    u.screen([
      u.statusBar(),
      u.appBar("Feed", { action: "search", actionLabel: "Search", actionKey: "empty-state" }),
      u.body([u.chips(["Tab one", "Tab two", "Tab three"]), post(u, 150), post(u, 150)], 12),
      u.tabBar(TABS, "feed"),
    ]),
  detail: (u) =>
    u.screen([
      u.statusBar(),
      u.appBar("Detail", { back: "feed", action: "share-2", actionLabel: "Share" }),
      u.body([
        picture(u, 240),
        u.s.heading("Item title", 2, { size: 24 }),
        bar(u, "100%"),
        bar(u, "96%"),
        bar(u, "70%"),
        outline(u, "Note", [
          u.s.text("Supporting content: reviews, specifications or related items.", {
            size: 13,
            ink: "muted",
          }),
          bar(u, "80%"),
          bar(u, "55%"),
        ]),
      ]),
      u.footer([u.primary("Primary action", "form"), u.secondary("Secondary action", "feed")]),
    ]),
  form: (u) =>
    u.screen([
      u.statusBar(),
      u.appBar("Form", { back: "feed" }),
      u.body(
        [
          u.input("Field label", "Placeholder", "type"),
          u.input("Another field", "Placeholder", "mail"),
          u.input("Choice", "Select an option", "chevron-down"),
          outline(u, "Upload", [
            u.s.text("Drop a picture here", { size: 14, ink: "muted", align: "center" }),
            picture(u, 110),
          ]),
          u.toggle("Option", "Short explanation", false),
        ],
        14,
      ),
      u.footer([u.primary("Submit", "account")]),
    ]),
  account: (u) =>
    u.screen([
      u.statusBar(),
      u.appBar("Account"),
      u.body([
        u.s.col(
          "Person",
          10,
          [u.s.badge("user-round", 88, "surface", "muted", 9999), bar(u, "40%", 14), bar(u, "28%")],
          { alignItems: "center" },
        ),
        u.rows([
          { icon: "square", title: "Row title", sub: "Supporting text" },
          { icon: "square", title: "Row title", sub: "Supporting text" },
          { icon: "square", title: "Row title", sub: "Supporting text" },
          { icon: "square", title: "Row title", sub: "Supporting text" },
        ]),
      ]),
      u.tabBar(TABS, "account"),
    ]),
  "empty-state": (u) =>
    u.screen([
      u.statusBar(),
      u.appBar("Search", { back: "feed" }),
      u.body([
        u.input("Search", "Type to search", "search"),
        u.s.col(
          "Nothing found",
          12,
          [
            u.s.badge("inbox", 88, "surface", "muted", 9999),
            u.s.heading("Nothing here yet", 2, { size: 20, align: "center" }),
            u.s.text("Say what will appear here and how to add the first one.", {
              size: 14,
              ink: "muted",
              align: "center",
            }),
          ],
          {
            alignItems: "center",
            ...padding(90, 24),
          },
        ),
      ]),
      u.footer([u.primary("Add the first item", "form")]),
    ]),
};
