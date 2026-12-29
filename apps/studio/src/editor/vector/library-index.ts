/** Finding shapes and icons by what people call them. */
import {
  ICONS,
  type IconInfo,
  SHAPES,
  type ShapeDefinition,
  type SolidIcon,
  searchIcons,
} from "@rune/graphics";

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

/** The same for the solid and two-tone icons, which have names and words of their own. */
export function findSolid(all: readonly SolidIcon[], query: string): SolidIcon[] {
  const called = alsoCalled(query);
  const q = query.trim().toLowerCase().replace(/\s+/g, "-");
  if (!q) return [...all];
  const score = ([name, words]: SolidIcon) => {
    if (name === q) return 0;
    if (name.startsWith(q)) return 1;
    if (name.includes(q)) return 2;
    const known = words.split(",");
    if (known.some((w) => w.startsWith(query.trim().toLowerCase()))) return 3;
    return called.some((w) => name.split("-").includes(w) || known.includes(w)) ? 4 : 5;
  };
  return all
    .map((icon) => [score(icon), icon] as const)
    .filter(([s]) => s < 5)
    .sort((a, b) => a[0] - b[0])
    .map(([, icon]) => icon);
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
      "quarter-circle",
      "arch",
      "squircle",
      "lens",
      "leaf",
      "egg",
      "quatrefoil",
    ],
  ],
  [
    "Stars and badges",
    [
      "star",
      "burst",
      "scallop",
      "sparkle",
      "asterisk",
      "flower",
      "shield",
      "banner",
      "bookmark",
      "pennant",
      "ticket",
      "tag",
      "crown",
      "heart",
    ],
  ],
  [
    "Arrows and signs",
    [
      "arrow",
      "double-arrow",
      "turn-arrow",
      "chevron",
      "plus",
      "cross",
      "tick",
      "speech-bubble",
      "thought-bubble",
      "pin",
      "bolt",
      "gear",
      "house",
      "sheet",
    ],
  ],
  ["Charts", ["ring", "pie", "gauge", "stairs", "rings", "dot-grid"]],
  ["Organic", ["blob", "cloud", "drop", "flame", "sun", "crescent"]],
  [
    "By hand",
    ["hand-circle", "hand-underline", "hand-arrow", "squiggle", "spiral", "brackets", "brace"],
  ],
  [
    "Lines and dividers",
    [
      "line",
      "wave-divider",
      "curve-divider",
      "slant-divider",
      "zigzag-divider",
      "hills-divider",
      "torn-divider",
    ],
  ],
];

const ICON_GROUPS: [string, RegExp][] = [
  ["Arrows", /^(arrow|chevron|move|corner|undo|redo|rotate|refresh)/],
  ["People", /user|person|people|baby|hand|smile|face|accessibility|contact/],
  [
    "Business",
    /business|commerce|finance|money|payment|bank|chart|briefcase|wallet|currency|shop|cart|price/,
  ],
  ["Contact", /mail|communication|phone|message|chat|send|map|location|globe|calendar|clock/],
  ["Media", /camera|image|photo|video|music|play|film|mic|speaker|volume/],
  ["Nature", /weather|sun|moon|cloud|leaf|tree|flower|animal|water|snow|bird|fish/],
  ["Food", /food|drink|coffee|kitchen|fruit|restaurant|cake|wine|beer|meal/],
  ["Travel", /travel|car|plane|train|bus|ship|bike|truck|hotel|luggage|transport/],
];
const groupFor = (text: readonly string[]) =>
  ICON_GROUPS.find(([, r]) => text.slice(0, 5).some((w) => r.test(w)))?.[0] ?? "Other";
const groupOf = new Map(ICONS.map((icon) => [icon.name, groupFor([icon.name, ...icon.keywords])]));
export const CATEGORIES = ["All", "Shapes", ...ICON_GROUPS.map(([name]) => name), "Other"] as const;
export type Category = (typeof CATEGORIES)[number];
export const iconGroup = (icon: IconInfo) => groupOf.get(icon.name) ?? "Other";
/** The makers' own classes that hold nearly everything, and so say nothing. */
const WIDE = /^(commerce|objects|communication|maps & travel|finances)$/;
const WHOLE = ICON_GROUPS.map(
  ([name, r]) => [name, new RegExp(`\\b(?:${r.source})s?\\b`)] as const,
);
const FOOD = /^(food|drinks?|beverages|fruit|kitchen)$/;
export const solidGroup = ([name, list]: SolidIcon): Category => {
  const words = list.split(",");
  if (words.some((w) => FOOD.test(w))) return "Food";
  const own = [name, ...words.filter((w) => !WIDE.test(w))];
  for (const word of own) {
    const found = WHOLE.find(([, r]) => r.test(word));
    if (found) return found[0];
  }
  return "Other";
};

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
