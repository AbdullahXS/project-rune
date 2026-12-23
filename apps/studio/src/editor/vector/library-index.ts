/** Finding shapes and icons by what people call them. */
import { ICONS, type IconInfo, SHAPES, type ShapeDefinition, searchIcons } from "@rune/graphics";

/** Words that mean the same here. Looking for one also finds the others. */
const SAME: string[][] = [
  ["buy", "shop", "cart", "basket", "store", "purchase", "checkout"],
  ["money", "price", "payment", "cash", "currency", "coin", "bank", "wallet"],
  ["person", "user", "people", "customer", "profile", "account", "team", "human"],
  ["call", "phone", "telephone", "mobile"],
  ["email", "mail", "letter", "message", "envelope", "inbox"],
  ["place", "location", "map", "address", "pin", "directions"],
  ["home", "house", "building"],
  ["picture", "photo", "image", "camera", "gallery"],
  ["film", "video", "movie", "play"],
  ["sound", "audio", "music", "speaker", "volume"],
  ["settings", "gear", "cog", "options", "preferences"],
  ["remove", "delete", "trash", "bin"],
  ["ok", "check", "tick", "done", "success", "yes", "correct"],
  ["cancel", "close", "x", "no", "wrong"],
  ["warning", "alert", "danger", "error"],
  ["idea", "light", "bulb", "lamp"],
  ["time", "clock", "hour", "schedule", "opening hours"],
  ["date", "calendar", "event", "appointment"],
  ["fast", "speed", "quick", "zap", "rocket"],
  ["safe", "secure", "security", "lock", "shield", "privacy"],
  ["delivery", "shipping", "truck", "package", "parcel"],
  ["food", "restaurant", "meal", "kitchen", "utensils"],
  ["drink", "coffee", "cup", "tea"],
  ["nature", "leaf", "plant", "tree", "eco"],
  ["world", "globe", "earth", "international"],
  ["growth", "chart", "graph", "trend", "statistics"],
  ["prize", "award", "trophy", "medal", "winner"],
  ["like", "heart", "love", "favourite", "favorite"],
  ["rating", "star", "review"],
  ["talk", "chat", "speech", "comment", "quote", "bubble"],
  ["circle", "round", "dot", "oval"],
  ["square", "box", "rectangle"],
  ["wave", "wavy", "squiggle", "curve"],
];

const words = (query: string) => query.trim().toLowerCase().split(/\s+/).filter(Boolean);

/** The query and what else it may be called. */
export function alsoCalled(query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const terms = q.length < 3 ? [q] : [q, q.replace(/(es|s)$/, "")];
  const more = SAME.filter((set) =>
    set.some((w) => terms.includes(w) || (q.length > 3 && w.startsWith(q))),
  ).flat();
  return [...new Set([...terms, ...more])];
}

export function findShapes(query: string): ShapeDefinition[] {
  const all = alsoCalled(query);
  if (all.length === 0) return [...SHAPES];
  const score = (shape: ShapeDefinition) => {
    const names = [shape.name.toLowerCase(), shape.id, ...shape.keywords];
    if (words(query).every((w) => names.some((n) => n.includes(w)))) return 0;
    return all.some((w) => names.some((n) => n === w || (w.length > 3 && n.includes(w)))) ? 1 : 2;
  };
  return SHAPES.map((s) => [score(s), s] as const)
    .filter(([s]) => s < 2)
    .sort((a, b) => a[0] - b[0])
    .map(([, s]) => s);
}

export function findIcons(query: string): IconInfo[] {
  const own = searchIcons(query, 400);
  const found = new Set(own.map((i) => i.name));
  const more = alsoCalled(query)
    .slice(1)
    .flatMap((w) => searchIcons(w, 24))
    .filter((i) => {
      if (found.has(i.name)) return false;
      found.add(i.name);
      return true;
    });
  return [...own, ...more];
}

export const SHAPE_GROUPS: [string, string[]][] = [
  [
    "Basic",
    [
      "rectangle",
      "circle",
      "ellipse",
      "pill",
      "triangle",
      "right-triangle",
      "diamond",
      "polygon",
      "parallelogram",
      "trapezoid",
      "semicircle",
      "arch",
    ],
  ],
  ["Stars and badges", ["star", "burst", "shield", "heart"]],
  ["Arrows and signs", ["arrow", "double-arrow", "chevron", "plus", "speech-bubble"]],
  ["Charts", ["ring", "pie", "gauge"]],
  ["Organic", ["blob", "cloud", "drop"]],
  ["Lines and dividers", ["line", "squiggle", "curve-divider", "slant-divider"]],
];

const ICON_GROUPS: [string, RegExp][] = [
  ["Arrows", /^(arrow|chevron|move|corner|undo|redo|rotate|refresh)/],
  ["People", /user|person|people|baby|hand|smile|face|accessibility|contact/],
  ["Business", /business|money|payment|bank|chart|briefcase|wallet|currency|shop|cart|price/],
  ["Contact", /mail|phone|message|chat|send|map|location|globe|calendar|clock/],
  ["Media", /camera|image|photo|video|music|play|film|mic|speaker|volume/],
  ["Nature", /weather|sun|moon|cloud|leaf|tree|flower|animal|water|snow|bird|fish/],
  ["Food", /food|drink|coffee|kitchen|fruit|restaurant|cake|wine|beer|meal/],
  ["Travel", /travel|car|plane|train|bus|ship|bike|truck|hotel|luggage|transport/],
];
const groupOf = new Map<string, string>();
for (const icon of ICONS) {
  const text = [icon.name, ...icon.keywords];
  const group = ICON_GROUPS.find(([, r]) => text.slice(0, 5).some((w) => r.test(w)))?.[0];
  groupOf.set(icon.name, group ?? "Other");
}
export const CATEGORIES = ["All", "Shapes", ...ICON_GROUPS.map(([name]) => name), "Other"] as const;
export type Category = (typeof CATEGORIES)[number];
export const iconGroup = (icon: IconInfo) => groupOf.get(icon.name) ?? "Other";

const KEY = "rune.library.recent";
export function recentPicks(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((v) => typeof v === "string").slice(0, 12) : [];
  } catch {
    return [];
  }
}
export function rememberPick(id: string): void {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify([id, ...recentPicks().filter((r) => r !== id)].slice(0, 12)),
    );
  } catch {
    // Without storage there is simply no list of recent picks.
  }
}
