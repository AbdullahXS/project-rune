/** Where the fonts of a design come from. */
import { isTauri } from "@tauri-apps/api/core";

const GOOGLE = "https://fonts.googleapis.com";
/** The Windows app answers Google's addresses itself, with the fonts it brings (src-tauri/src/fonts.rs). */
export const APP_FONTS = "http://rune-fonts.localhost";

/** Turns a Google Fonts stylesheet address into the one to load here. Exports keep Google's. */
export const fontSource = <T extends string | null>(href: T): T =>
  (href !== null && isTauri() ? href.replace(GOOGLE, APP_FONTS) : href) as T;
