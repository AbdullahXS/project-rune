/** Where the fonts of a design come from. */
import { isTauri } from "@tauri-apps/api/core";
import { schemeOrigin } from "../platform/device.ts";

const GOOGLE = "https://fonts.googleapis.com";
const APP_FONTS = schemeOrigin("rune-fonts");
/** The same for the content policy of a page with a design in it. */
export const APP_FONTS_POLICY = APP_FONTS.startsWith("http") ? APP_FONTS : "rune-fonts:";

/**
 * Turns a Google Fonts stylesheet address into the one to load here. The app answers it itself, with
 * the fonts it brings (src-tauri/src/fonts.rs). Exports keep Google's.
 */
export const fontSource = <T extends string | null>(href: T): T =>
  (href !== null && isTauri() ? href.replace(GOOGLE, APP_FONTS) : href) as T;
