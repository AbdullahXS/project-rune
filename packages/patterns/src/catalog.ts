/**
 * What the New project dialog needs to list templates: names, frames, sizes and looks.
 * Kept free of builder code so listing is cheap; the builders load when a type is opened.
 */
import { LOOKS } from "./looks.ts";
import { SITE_META } from "./site-data.ts";
import { getSize, type SizePreset } from "./sizes.ts";
import type { Look } from "./theme.ts";

export { LOOKS };

export type ProjectKind = "website" | "ui" | "graphic";

export interface FrameInfo {
  key: string;
  name: string;
}

export interface CatalogEntry {
  id: string;
  kind: ProjectKind;
  name: string;
  category: string;
  description: string;
  keywords: string;
  frames: readonly FrameInfo[];
  look: Look;
  /** Whether a light/dark switch makes sense. */
  appearance: boolean;
  /** UI kits: which devices suit the layout. */
  layout?: "phone" | "computer";
  /** Graphics: size preset ids the composition supports; the first is the default. */
  sizes?: readonly string[];
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
export const frames = (...names: string[]): FrameInfo[] =>
  names.map((name) => ({ key: slug(name), name }));

// ── UI kits ───────────────────────────────────────────────────────────────────

const ui = (
  id: string,
  name: string,
  category: string,
  layout: "phone" | "computer",
  look: Look,
  names: string[],
  description: string,
  keywords = "",
): CatalogEntry => ({
  id,
  kind: "ui",
  name,
  category,
  description,
  keywords,
  layout,
  look,
  appearance: true,
  frames: frames(...names),
});

export const UI_ENTRIES: readonly CatalogEntry[] = [
  ui(
    "ui-banking",
    "Mobile banking",
    "Finance",
    "phone",
    LOOKS.harbor,
    ["Home", "Card", "Send", "Activity", "Sign in"],
    "Balance, payment card, transfers and spending for a money app.",
    "bank wallet fintech payments",
  ),
  ui(
    "ui-food",
    "Food ordering",
    "Food",
    "phone",
    LOOKS.ember,
    ["Browse", "Kitchen", "Dish", "Basket", "Tracking"],
    "From finding a kitchen to watching the courier arrive.",
    "delivery restaurant menu",
  ),
  ui(
    "ui-fitness",
    "Fitness coach",
    "Health",
    "phone",
    LOOKS.volt,
    ["Today", "Workouts", "Session", "Progress", "Profile"],
    "Daily rings, workout library, live session and progress charts.",
    "gym health training",
  ),
  ui(
    "ui-chat",
    "Team chat",
    "Social",
    "phone",
    LOOKS.iris,
    ["Chats", "Conversation", "People", "New group", "Profile"],
    "Inbox, threaded conversation, contacts and group setup.",
    "messaging inbox",
  ),
  ui(
    "ui-shop",
    "Fashion shop",
    "Commerce",
    "phone",
    LOOKS.atelier,
    ["Store", "Category", "Product", "Bag", "Checkout", "Confirmed"],
    "A complete shopping journey for a clothing brand.",
    "ecommerce store cart",
  ),
  ui(
    "ui-analytics",
    "Analytics dashboard",
    "Dashboard",
    "computer",
    LOOKS.ledger,
    ["Overview", "Reports", "Customers", "Billing"],
    "A desktop product with sidebar, metrics, charts and tables.",
    "saas admin metrics",
  ),
  ui(
    "ui-crm",
    "CRM admin",
    "Dashboard",
    "computer",
    LOOKS.studio,
    ["Contacts", "Contact", "Pipeline", "Tasks"],
    "Data tables, a record page, a deal board and a task list.",
    "sales admin table",
  ),
  ui(
    "ui-onboarding",
    "Sign-in and settings",
    "Essentials",
    "phone",
    LOOKS.orchid,
    ["Welcome", "Create account", "Interests", "Sign in", "Settings", "Notifications"],
    "Onboarding, registration and settings flows for any app.",
    "login signup preferences",
  ),
  ui(
    "ui-wireframe",
    "Wireframe kit",
    "Wireframe",
    "phone",
    LOOKS.blueprint,
    ["Splash", "Feed", "Detail", "Form", "Account", "Empty state"],
    "Low-fidelity screens for planning a flow before styling it.",
    "lofi sketch prototype",
  ),
  ui(
    "ui-design-system",
    "Design system starter",
    "Design system",
    "computer",
    LOOKS.studio,
    ["Foundations", "Type", "Controls", "Patterns"],
    "Colour, type and component sheets with reusable components.",
    "styleguide tokens components",
  ),
];

// ── graphics ──────────────────────────────────────────────────────────────────

const gfx = (
  id: string,
  name: string,
  category: string,
  look: Look,
  sizes: string[],
  description: string,
  pages: string[] = ["Artwork"],
  appearance = true,
): CatalogEntry => ({
  id,
  kind: "graphic",
  name,
  category,
  description,
  keywords: "",
  look,
  appearance,
  sizes,
  frames: frames(...pages),
});

const FEED = ["social", "ig-portrait", "story"];
const SLIDES = ["slide", "slide-43"];
const SHEET = ["a3", "a4", "a5", "poster"];

export const GRAPHIC_ENTRIES: readonly CatalogEntry[] = [
  gfx(
    "gfx-launch",
    "Product launch post",
    "Social posts",
    LOOKS.cobalt,
    FEED,
    "A new product on a bold stage.",
  ),
  gfx(
    "gfx-quote",
    "Quote card",
    "Social posts",
    LOOKS.blush,
    FEED,
    "A pull quote set in an elegant serif.",
  ),
  gfx(
    "gfx-sale",
    "Season sale",
    "Social posts",
    LOOKS.citrus,
    FEED,
    "A giant number that stops the scroll.",
  ),
  gfx(
    "gfx-event",
    "Event announcement",
    "Social posts",
    LOOKS.signal,
    FEED,
    "Date, place and geometry in a strict grid.",
  ),
  gfx(
    "gfx-tips",
    "Tip carousel",
    "Social posts",
    LOOKS.pine,
    ["social", "ig-portrait"],
    "Three swipeable slides of advice.",
    ["Cover", "Tip one", "Tip two"],
  ),
  gfx(
    "gfx-story-drink",
    "New drink story",
    "Stories",
    LOOKS.blush,
    ["story"],
    "A seasonal menu item, full height.",
  ),
  gfx(
    "gfx-story-countdown",
    "Countdown story",
    "Stories",
    LOOKS.grape,
    ["story"],
    "Days to go, with rings.",
  ),
  gfx(
    "gfx-story-travel",
    "Travel story",
    "Stories",
    LOOKS.sky,
    ["story"],
    "A destination with a landscape poster.",
  ),
  gfx(
    "gfx-thumb-code",
    "Tutorial thumbnail",
    "Thumbnails",
    LOOKS.grape,
    ["youtube"],
    "Big promise, code window.",
  ),
  gfx(
    "gfx-thumb-talk",
    "Interview thumbnail",
    "Thumbnails",
    LOOKS.citrus,
    ["youtube"],
    "Guest portrait and a punchy line.",
  ),
  gfx(
    "gfx-pin-recipe",
    "Recipe pin",
    "Social posts",
    LOOKS.pine,
    ["pinterest"],
    "A tall recipe card for saving.",
  ),
  gfx(
    "gfx-deck-pitch",
    "Pitch deck",
    "Presentations",
    LOOKS.midnightGold,
    SLIDES,
    "Six slides from problem to ask.",
    ["Title", "Problem", "Solution", "Traction", "Team", "Ask"],
  ),
  gfx(
    "gfx-deck-review",
    "Quarterly review",
    "Presentations",
    LOOKS.paper,
    SLIDES,
    "Numbers, chart, timeline and next steps.",
    ["Title", "Highlights", "Revenue", "Timeline", "Next"],
  ),
  gfx(
    "gfx-deck-proposal",
    "Creative proposal",
    "Presentations",
    LOOKS.swiss,
    SLIDES,
    "An agency pitch in a Swiss grid.",
    ["Cover", "Brief", "Idea", "Plan", "Budget"],
  ),
  gfx(
    "gfx-poster-jazz",
    "Music night poster",
    "Posters",
    LOOKS.midnightGold,
    SHEET,
    "Concentric sound and tall type.",
  ),
  gfx(
    "gfx-poster-show",
    "Exhibition poster",
    "Posters",
    LOOKS.swiss,
    SHEET,
    "A geometric grid for a design show.",
  ),
  gfx(
    "gfx-poster-market",
    "Market poster",
    "Posters",
    LOOKS.pine,
    SHEET,
    "Fresh produce and weekend hours.",
  ),
  gfx(
    "gfx-flyer-gym",
    "Gym flyer",
    "Flyers",
    LOOKS.signal,
    ["a5", "a4", "letter"],
    "Hard diagonals and one clear offer.",
  ),
  gfx(
    "gfx-flyer-house",
    "Open house flyer",
    "Flyers",
    LOOKS.sky,
    ["a5", "a4", "letter"],
    "A home, its facts and the viewing time.",
  ),
  gfx(
    "gfx-card-studio",
    "Studio business card",
    "Business cards",
    LOOKS.cobalt,
    ["card"],
    "Front and back in solid colour.",
    ["Front", "Back"],
  ),
  gfx(
    "gfx-card-classic",
    "Classic business card",
    "Business cards",
    LOOKS.ivory,
    ["card"],
    "Quiet serif, generous margin.",
    ["Front", "Back"],
  ),
  gfx(
    "gfx-invoice",
    "Invoice",
    "Documents",
    LOOKS.paper,
    ["a4", "letter"],
    "Line items, totals and payment details.",
    ["Invoice"],
    false,
  ),
  gfx(
    "gfx-letterhead",
    "Letterhead",
    "Documents",
    LOOKS.paper,
    ["a4", "letter"],
    "A branded letter ready to fill in.",
    ["Letter"],
    false,
  ),
  gfx(
    "gfx-ad-app",
    "App banner ad",
    "Ads",
    LOOKS.iris,
    [
      "ad-social",
      "ad-mrec",
      "ad-half",
      "ad-leaderboard",
      "ad-billboard",
      "ad-skyscraper",
      "ad-mobile",
    ],
    "One message across seven banner sizes.",
  ),
  gfx(
    "gfx-ad-coffee",
    "Cafe offer ad",
    "Ads",
    LOOKS.blush,
    ["ad-mrec", "ad-half", "ad-billboard", "ad-social"],
    "A warm offer with illustration.",
  ),
  gfx(
    "gfx-certificate",
    "Certificate",
    "Certificates",
    LOOKS.ivory,
    ["a4", "letter"],
    "A framed award with seal and signatures.",
  ),
  gfx(
    "gfx-menu-bistro",
    "Bistro menu",
    "Menus",
    LOOKS.ivory,
    ["a4", "a5", "letter"],
    "A classic two-course menu.",
  ),
  gfx(
    "gfx-menu-cafe",
    "Cafe menu board",
    "Menus",
    LOOKS.pine,
    ["a4", "a3", "a5"],
    "Drinks and bakes in bold columns.",
  ),
];

// ── websites ──────────────────────────────────────────────────────────────────

export const SITE_ENTRIES: readonly CatalogEntry[] = SITE_META.map((t) => ({
  id: t.id,
  kind: "website" as const,
  name: t.name,
  category: t.category,
  description: t.description,
  keywords: t.keywords,
  look: t.look,
  appearance: true,
  frames: t.pages.map((p) => ({ key: p.slug || "home", name: p.name })),
}));

/** App kits and graphics that have a builder. Entries join this list as they are finished. */
const BUILT = new Set(
  "ui-banking ui-food ui-analytics gfx-launch gfx-quote gfx-sale gfx-event gfx-poster-jazz gfx-deck-pitch".split(
    " ",
  ),
);

export const CATALOG: readonly CatalogEntry[] = [
  ...SITE_ENTRIES,
  ...[...UI_ENTRIES, ...GRAPHIC_ENTRIES].filter((e) => BUILT.has(e.id)),
];

export const getEntry = (id: string): CatalogEntry | undefined => CATALOG.find((e) => e.id === id);
export const catalogFor = (kind: ProjectKind): CatalogEntry[] =>
  CATALOG.filter((e) => e.kind === kind);
export const categoriesFor = (kind: ProjectKind): string[] => [
  ...new Set(catalogFor(kind).map((e) => e.category)),
];
/** The sizes a graphic template offers, as presets. */
export const entrySizes = (entry: CatalogEntry): SizePreset[] =>
  (entry.sizes ?? []).flatMap((id) => getSize(id) ?? []);
