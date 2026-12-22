export type PaletteRole = "bg" | "surface" | "text" | "muted" | "accent" | "onAccent" | "border";

export interface PalettePreset {
  id: string;
  name: string;
  mode: "light" | "dark";
  tags: readonly string[];
  /** #RRGGBB */
  colors: Readonly<Record<PaletteRole, string>>;
}

const p = (
  id: string,
  name: string,
  mode: "light" | "dark",
  tags: readonly string[],
  [bg, surface, text, muted, accent, onAccent, border]: readonly [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ],
): PalettePreset => ({
  id,
  name,
  mode,
  tags,
  colors: { bg, surface, text, muted, accent, onAccent, border },
});

/** Curated palettes. Every one passes `checkPalette` (enforced by tests). */
export const PALETTES: readonly PalettePreset[] = [
  // ── light ──
  p(
    "daylight",
    "Daylight",
    "light",
    ["neutral", "clean", "saas", "blue"],
    ["#FFFFFF", "#F4F5F7", "#101217", "#5A6270", "#3D5AFE", "#FFFFFF", "#D9DDE3"],
  ),
  p(
    "paper-ink",
    "Paper & Ink",
    "light",
    ["editorial", "warm", "orange", "print"],
    ["#FBFAF7", "#F2EFE8", "#1A1814", "#6B655A", "#C2410C", "#FFFFFF", "#DDD8CC"],
  ),
  p(
    "sage-studio",
    "Sage Studio",
    "light",
    ["calm", "organic", "green", "wellness"],
    ["#F7F8F4", "#ECEFE6", "#1F2A22", "#5C6B60", "#2F6B4F", "#FFFFFF", "#CBD2C2"],
  ),
  p(
    "terracotta",
    "Terracotta",
    "light",
    ["warm", "earthy", "craft", "red"],
    ["#FFF8F3", "#F8EBE1", "#2B1A14", "#7A5B4C", "#B4421F", "#FFFFFF", "#E0C6B5"],
  ),
  p(
    "ocean-breeze",
    "Ocean Breeze",
    "light",
    ["fresh", "cool", "travel", "blue"],
    ["#F5FAFC", "#E6F1F6", "#0E2230", "#4A6575", "#0A7EA4", "#FFFFFF", "#BCD3DF"],
  ),
  p(
    "lavender-mist",
    "Lavender Mist",
    "light",
    ["soft", "creative", "purple", "playful"],
    ["#FAF8FF", "#EFEBFA", "#1E1633", "#655C80", "#6D3FD1", "#FFFFFF", "#D2CAE8"],
  ),
  p(
    "rosewater",
    "Rosewater",
    "light",
    ["soft", "beauty", "pink", "lifestyle"],
    ["#FFF7F8", "#FBE8EB", "#2A1318", "#7C5560", "#C3254F", "#FFFFFF", "#E5C4CB"],
  ),
  p(
    "monochrome",
    "Monochrome",
    "light",
    ["minimal", "neutral", "bold", "portfolio"],
    ["#FFFFFF", "#F3F3F3", "#0A0A0A", "#636363", "#111111", "#FFFFFF", "#D4D4D4"],
  ),
  p(
    "desert-sand",
    "Desert Sand",
    "light",
    ["warm", "earthy", "hospitality", "gold"],
    ["#FAF5EB", "#F0E7D3", "#2A2316", "#6F6347", "#8A5A00", "#FFFFFF", "#D6C8A8"],
  ),
  p(
    "fresh-mint",
    "Fresh Mint",
    "light",
    ["fresh", "health", "green", "friendly"],
    ["#F6FCF9", "#E3F5EC", "#0F2A20", "#3F6B58", "#0B7A5A", "#FFFFFF", "#B6D9C7"],
  ),
  p(
    "citrus-pop",
    "Citrus Pop",
    "light",
    ["vibrant", "playful", "yellow", "retail"],
    ["#FFFDF2", "#FFF4C2", "#1D1A05", "#64601F", "#FFD60A", "#1D1A05", "#E3D78F"],
  ),
  p(
    "nordic-frost",
    "Nordic Frost",
    "light",
    ["cool", "minimal", "corporate", "blue"],
    ["#F4F7FA", "#E8EEF4", "#16202B", "#566678", "#2E5E8C", "#FFFFFF", "#C6D1DC"],
  ),
  p(
    "coral-studio",
    "Coral Studio",
    "light",
    ["vibrant", "agency", "coral", "friendly"],
    ["#FFFFFF", "#FFF1EE", "#1B1B1F", "#64646E", "#FF5A4A", "#1B1B1F", "#EBCBC5"],
  ),
  p(
    "editorial-cream",
    "Editorial Cream",
    "light",
    ["editorial", "magazine", "red", "classic"],
    ["#F3EFE6", "#E9E3D4", "#14213D", "#55607A", "#D62828", "#FFFFFF", "#CBC2AB"],
  ),
  // ── dark ──
  p(
    "midnight",
    "Midnight",
    "dark",
    ["neutral", "saas", "tech", "blue"],
    ["#0B0D12", "#14171F", "#EEF0F5", "#98A0B2", "#6C8CFF", "#0B0D12", "#2A2F3C"],
  ),
  p(
    "graphite",
    "Graphite",
    "dark",
    ["neutral", "pro", "tool", "orange"],
    ["#121212", "#1C1C1E", "#F2F2F2", "#A0A0A6", "#FF9F0A", "#121212", "#323236"],
  ),
  p(
    "deep-forest",
    "Deep Forest",
    "dark",
    ["organic", "calm", "green", "nature"],
    ["#0C1510", "#14211A", "#E8F2EC", "#8FAA9A", "#4ADE80", "#07120B", "#2A4034"],
  ),
  p(
    "aubergine",
    "Aubergine",
    "dark",
    ["creative", "rich", "purple", "music"],
    ["#140D1C", "#1E1429", "#F3ECFA", "#A794BD", "#C084FC", "#140D1C", "#3A2A50"],
  ),
  p(
    "ember",
    "Ember",
    "dark",
    ["warm", "bold", "orange", "food"],
    ["#140C09", "#21130E", "#FBEFE8", "#B79384", "#FF6B35", "#140C09", "#40251B"],
  ),
  p(
    "abyss-teal",
    "Abyss Teal",
    "dark",
    ["cool", "tech", "cyan", "ocean"],
    ["#06161A", "#0D2329", "#E6F6F8", "#86AEB5", "#22D3EE", "#06161A", "#234750"],
  ),
  p(
    "slate-night",
    "Slate Night",
    "dark",
    ["corporate", "developer", "blue", "calm"],
    ["#0F172A", "#1E293B", "#F1F5F9", "#94A3B8", "#38BDF8", "#0F172A", "#334155"],
  ),
  p(
    "noir-gold",
    "Noir Gold",
    "dark",
    ["luxury", "elegant", "gold", "fashion"],
    ["#0A0A0A", "#151515", "#F5F0E6", "#A39B88", "#D4AF37", "#0A0A0A", "#2E2E2E"],
  ),
  p(
    "crimson-night",
    "Crimson Night",
    "dark",
    ["bold", "dramatic", "red", "events"],
    ["#130A0C", "#1F1013", "#FBEDEF", "#B18C93", "#F43F5E", "#130A0C", "#40212A"],
  ),
  p(
    "synthwave",
    "Synthwave",
    "dark",
    ["vibrant", "gaming", "pink", "retro"],
    ["#0D0221", "#1A0B3B", "#F6E9FF", "#B79AD9", "#FF2E97", "#0D0221", "#3F2373"],
  ),
  p(
    "dusk-mauve",
    "Dusk Mauve",
    "dark",
    ["soft", "elegant", "purple", "lifestyle"],
    ["#1A1620", "#251F2D", "#EFE8F5", "#A89BB5", "#E0A3FF", "#1A1620", "#41374F"],
  ),
  p(
    "terminal-green",
    "Terminal Green",
    "dark",
    ["developer", "retro", "green", "hacker"],
    ["#020A04", "#08160B", "#D6FFE0", "#6FAF82", "#00FF6A", "#020A04", "#164022"],
  ),
  p(
    "arctic-night",
    "Arctic Night",
    "dark",
    ["cool", "calm", "nordic", "blue"],
    ["#1B222C", "#232C38", "#E8EDF3", "#9AA8B8", "#88C0D0", "#1B222C", "#3B4757"],
  ),
  p(
    "espresso",
    "Espresso",
    "dark",
    ["warm", "cafe", "earthy", "orange"],
    ["#1A1210", "#251A17", "#F5EAE2", "#B09585", "#E8A87C", "#1A1210", "#44322B"],
  ),
];
