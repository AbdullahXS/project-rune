import { avatar } from "../art.ts";
import { padding, token } from "../scene.ts";
import { mountains } from "../scenery.ts";
import type { Screens, TabItem, Ui } from "./kit.ts";

const TABS: TabItem[] = [
  { icon: "message-circle", label: "Chats", key: "chats" },
  { icon: "users", label: "People", key: "people" },
  { icon: "user-round", label: "Profile", key: "profile" },
];

/** A row with a portrait, a name, a line of text and an optional time. */
function person(u: Ui, variant: number, name: string, line: string, time = "", key?: string) {
  const { s } = u;
  const component = key ? "Thread row, linked" : "Thread row";
  s.define(component, (part) =>
    s.row(
      component,
      12,
      [
        part("face", s.vec(avatar(0), 48, 48)),
        s.col(
          "Thread text",
          2,
          [
            key
              ? part(
                  "name",
                  s.button("Name", {
                    fill: "none",
                    ink: "text",
                    size: 15,
                    height: 22,
                    padX: 0,
                    weight: 700,
                    style: { justifyContent: "flex-start" },
                  }),
                )
              : part("name", s.text("Name", { size: 15, weight: 700 })),
            part("line", s.text("Message", { size: 13, ink: "muted" })),
          ],
          { flexGrow: 1, minWidth: 0 },
        ),
        part("time", s.text("09:00", { size: 12, ink: "muted", nowrap: true })),
      ],
      { ...padding(10, 4), flexShrink: 0 },
    ),
  );
  const href = key ? u.go(key) : undefined;
  return s.use(component, {
    face: { assetId: s.artId(avatar(variant)) },
    name: { text: name, ...(href && { href }) },
    line: { text: line },
    time: { text: time || " " },
  });
}

/** A message bubble; `mine` sits on the right in the accent colour. */
function bubble(u: Ui, text: string, mine = false) {
  const { s } = u;
  const name = mine ? "Bubble, sent" : "Bubble, received";
  const fill = mine ? "accent" : "surface";
  s.define(name, (part) =>
    s.row(
      name,
      0,
      [
        s.box(
          "Bubble",
          { maxWidth: 270, ...padding(11, 15), borderRadius: 20, backgroundColor: token(fill) },
          [
            part(
              "text",
              s.text("Message", { size: 15, ink: s.readable(fill, mine ? "onAccent" : "text") }),
            ),
          ],
        ),
      ],
      { justifyContent: mine ? "flex-end" : "flex-start", flexShrink: 0 },
    ),
  );
  return s.use(name, { text: { text } });
}

export const chat: Screens = {
  chats: (u) =>
    u.screen([
      u.statusBar(),
      u.appBar("Chats", { action: "pencil", actionLabel: "New group", actionKey: "new-group" }),
      u.body(
        [
          u.input("Search", "Search messages", "search"),
          u.s.col(
            "Threads",
            2,
            [
              person(u, 1, "Design crit", "Ines: the new header is up", "10:12", "conversation"),
              person(u, 2, "Ravi Menon", "Sending the brief now", "09:48", "conversation"),
              person(u, 3, "Launch room", "Omar: tickets are closed", "Tue", "conversation"),
              person(u, 4, "Lena Fischer", "Lunch on Friday?", "Mon", "conversation"),
              person(u, 5, "Studio", "Plants have been watered", "Mon", "conversation"),
              person(u, 6, "Theo Martin", "Photo", "12 Dec", "conversation"),
            ],
            { alignItems: "stretch" },
          ),
        ],
        10,
      ),
      u.tabBar(TABS, "chats"),
    ]),
  conversation: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Design crit", {
        back: "chats",
        action: "users",
        actionLabel: "Members",
        actionKey: "people",
      }),
      u.body(
        [
          s.text("Today", { size: 12, ink: "muted", weight: 600, align: "center" }),
          bubble(u, "The new header is up. Have a look when you can."),
          s.row("Attachment", 0, [
            s.vec(mountains(), 230, 170, { borderRadius: 18, overflow: "hidden" }),
          ]),
          bubble(u, "Love the horizon line. Can the title sit a little lower?", true),
          bubble(u, "Yes, moving it 24 px down."),
          bubble(u, "Perfect. Ship it on Thursday.", true),
          s.text("Seen by Ines and Ravi", { size: 12, ink: "muted", align: "right" }),
        ],
        10,
      ),
      s.row(
        "Composer",
        10,
        [
          u.roundButton("paperclip", "Attach a file"),
          s.row(
            "Message field",
            8,
            [
              s.text("Write a message", { size: 15, ink: "muted", style: { flexGrow: 1 } }),
              s.icon("image", 20, "muted"),
            ],
            {
              flexGrow: 1,
              minHeight: 44,
              paddingLeft: 16,
              paddingRight: 14,
              borderRadius: 9999,
              backgroundColor: token("surface"),
            },
          ),
          u.roundButton("send", "Send", undefined, "accent"),
        ],
        { ...padding(10, 16), paddingBottom: 28, flexShrink: 0 },
      ),
    ]);
  },
  people: (u) =>
    u.screen([
      u.statusBar(),
      u.appBar("People", { action: "plus", actionLabel: "New group", actionKey: "new-group" }),
      u.body(
        [
          u.input("Search", "Name or team", "search"),
          u.label("Online now"),
          person(u, 1, "Ines Duarte", "Product design", "", "conversation"),
          person(u, 2, "Ravi Menon", "Research", "", "conversation"),
          person(u, 3, "Omar Haddad", "Engineering", "", "conversation"),
          u.label("Away"),
          person(u, 4, "Lena Fischer", "Marketing", "2 h"),
          person(u, 6, "Theo Martin", "Sales", "1 d"),
        ],
        8,
      ),
      u.tabBar(TABS, "people"),
    ]),
  "new-group": (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("New group", { back: "chats" }),
      u.body(
        [
          u.input("Group name", "Spring campaign", "users"),
          u.label("Members · 3"),
          s.row(
            "Chosen",
            14,
            ["Ines", "Ravi", "Omar"].map((name, i) =>
              s.col(
                "Member",
                4,
                [s.vec(avatar(i + 1), 56, 56), s.text(name, { size: 12, weight: 600 })],
                {
                  alignItems: "center",
                },
              ),
            ),
            { flexShrink: 0 },
          ),
          u.toggle("Only admins post", "Members can still react", false),
          u.toggle("Keep history", "New members see past messages", true),
        ],
        14,
      ),
      u.footer([u.primary("Create group", "conversation")]),
    ]);
  },
  profile: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Profile"),
      u.body([
        s.col(
          "Me",
          6,
          [
            s.vec(avatar(5), 104, 104),
            s.text("Noor Haddad", { size: 22, weight: 700, font: "display" }),
            s.text("Heads down until 14:00", { size: 14, ink: "muted" }),
          ],
          { alignItems: "center", ...padding(8, 0) },
        ),
        u.toggle("Notifications", "Mentions and direct messages", true),
        u.toggle("Do not disturb", "From 19:00 to 08:00", true),
        u.rows([
          { icon: "palette", title: "Appearance", sub: "Theme and text size" },
          { icon: "lock", title: "Privacy", sub: "Read receipts, blocked people" },
        ]),
      ]),
      u.tabBar(TABS, "profile"),
    ]);
  },
};
