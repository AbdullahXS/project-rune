import { colors, type Look } from "./theme.ts";

/** The template identities: palette, pop colour, type pairing and corner radius. */
export const LOOKS = {
  /** Blank projects, when a palette or font is chosen. */
  neutral: {
    colors: colors("#FFFFFF", "#F4F5F7", "#101217", "#5A6270", "#3D5AFE", "#FFFFFF", "#D9DDE3"),
    pop: "#FF8A3D",
    pairing: "inter-neutral",
  },
  harbor: {
    colors: colors("#F3F6F4", "#FFFFFF", "#0E1F1A", "#52665F", "#0F6B52", "#FFFFFF", "#D5DFDA"),
    alt: colors("#0B1512", "#13211C", "#EAF3EF", "#93A99F", "#4FD1A5", "#062017", "#26382F"),
    pop: "#F2B441",
    pairing: "sora-manrope",
    radius: 20,
  },
  ember: {
    colors: colors("#FFF8F2", "#FFFFFF", "#2A160C", "#7A5C4C", "#C2410C", "#FFFFFF", "#EFDCCF"),
    pop: "#F6B73C",
    pairing: "bricolage-inter",
    radius: 18,
  },
  volt: {
    colors: colors("#0C0E12", "#171A21", "#F4F6FA", "#9AA2B1", "#C6F432", "#101500", "#2A2F3A"),
    alt: colors("#F6F7F2", "#FFFFFF", "#12150D", "#5B6250", "#4D6B00", "#FFFFFF", "#DDE1CF"),
    pop: "#FF7A45",
    pairing: "space-grotesk-dm",
    radius: 22,
  },
  iris: {
    colors: colors("#F7F6FD", "#FFFFFF", "#191433", "#625C80", "#5B45E0", "#FFFFFF", "#DEDAF2"),
    pop: "#FF8A6B",
    pairing: "jakarta-startup",
    radius: 18,
  },
  atelier: {
    colors: colors("#F5F1EA", "#FFFFFF", "#171512", "#69635A", "#171512", "#F5F1EA", "#DDD6C9"),
    pop: "#D9542B",
    pairing: "instrument-pair",
    radius: 6,
  },
  ledger: {
    colors: colors("#F5F7FA", "#FFFFFF", "#101828", "#566173", "#1D4ED8", "#FFFFFF", "#DCE1EA"),
    alt: colors("#0C111D", "#161D2D", "#EEF2F8", "#98A2B8", "#7BA2FF", "#08122B", "#2B3448"),
    pop: "#0EA5A0",
    pairing: "plex-technical",
    radius: 10,
  },
  fern: {
    colors: colors("#FBFAF6", "#FFFFFF", "#1C2620", "#5D6A60", "#2F5D46", "#FFFFFF", "#E0E1D5"),
    pop: "#D97745",
    pairing: "fraunces-inter",
    radius: 14,
  },
  orchid: {
    colors: colors("#FDF6FA", "#FFFFFF", "#2B1024", "#77586E", "#A51D78", "#FFFFFF", "#EBD6E4"),
    pop: "#FF9F45",
    pairing: "poppins-nunito",
    radius: 24,
  },
  blueprint: {
    colors: colors("#FFFFFF", "#F1F2F4", "#1A1D23", "#5C636F", "#3A414E", "#FFFFFF", "#C4C9D2"),
    pop: "#8B93A1",
    pairing: "plex-technical",
    radius: 6,
  },
  studio: {
    colors: colors("#F8F7F4", "#FFFFFF", "#141416", "#5F5F66", "#3F3BD8", "#FFFFFF", "#E2E0DA"),
    pop: "#FF6A3D",
    pairing: "outfit-clean",
    radius: 12,
  },
  // graphic looks
  signal: {
    colors: colors("#F4EFE6", "#FFFFFF", "#17130F", "#6A6157", "#D9381E", "#FFFFFF", "#DCD2C2"),
    pop: "#1F6FEB",
    pairing: "archivo-poster",
    radius: 0,
  },
  midnightGold: {
    colors: colors("#101322", "#1A1E33", "#F6F1E4", "#ABA8B8", "#E5B453", "#14100A", "#33384F"),
    pop: "#E4604E",
    pairing: "playfair-source",
    radius: 8,
  },
  citrus: {
    colors: colors("#FFD84D", "#FFF1B8", "#1C1606", "#4F4520", "#1C1606", "#FFD84D", "#C9A92C"),
    pop: "#F2542D",
    pairing: "syne-work",
    radius: 28,
  },
  cobalt: {
    colors: colors("#1B34C9", "#2440E0", "#FFFFFF", "#CBD3FF", "#C8FF5A", "#10200A", "#4A63E8"),
    pop: "#FF8AB5",
    pairing: "bricolage-inter",
    radius: 20,
  },
  blush: {
    colors: colors("#F9E4DC", "#FFF4EF", "#3A1710", "#7C4C41", "#A83A24", "#FFFFFF", "#E6C3B7"),
    pop: "#2F6F62",
    pairing: "dm-serif-sans",
    radius: 16,
  },
  pine: {
    colors: colors("#12332A", "#1B4438", "#F3EEDD", "#A9C2B4", "#F29E4C", "#1F1204", "#2F5A4B"),
    pop: "#E9DD9A",
    pairing: "fraunces-inter",
    radius: 12,
  },
  paper: {
    colors: colors("#FFFFFF", "#F5F3EF", "#14130F", "#5E5B52", "#1F4E5F", "#FFFFFF", "#DDD9D0"),
    pop: "#C9772E",
    pairing: "baskerville-karla",
    radius: 4,
  },
  grape: {
    colors: colors("#1D0F33", "#2C1A4A", "#F7F0FF", "#BCA9DA", "#FF5CA8", "#24041A", "#43306A"),
    pop: "#5CE1C6",
    pairing: "unbounded-manrope",
    radius: 24,
  },
  ivory: {
    colors: colors("#FBF8F1", "#F2EDE0", "#23201A", "#6A6456", "#7A5A14", "#FFFFFF", "#D9CFB8"),
    pop: "#2E4A3F",
    pairing: "cormorant-proza",
    radius: 0,
  },
  swiss: {
    colors: colors("#EDEDEA", "#FFFFFF", "#0D0D0D", "#55554F", "#E5341A", "#FFFFFF", "#C9C9C3"),
    pop: "#0B57D0",
    pairing: "inter-neutral",
    radius: 0,
  },
  sky: {
    colors: colors("#DCF0F7", "#FFFFFF", "#0C2B39", "#3E6172", "#0A6C8F", "#FFFFFF", "#B4D7E4"),
    pop: "#FF7D4D",
    pairing: "outfit-clean",
    radius: 24,
  },
} satisfies Record<string, Look>;
