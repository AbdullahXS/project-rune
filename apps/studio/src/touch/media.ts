/** What kind of screen this is. The same conditions as in touch.css. */
import { useSyncExternalStore } from "react";

export const COARSE = "(pointer: coarse)";
/** A phone held upright: one column, the tools below, panels as sheets from below. */
export const PHONE = "(pointer: coarse) and (max-width: 640px)";

const list = (query: string) => globalThis.matchMedia?.(query);
export const matches = (query: string) => list(query)?.matches ?? false;

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const media = list(query);
      media?.addEventListener("change", notify);
      return () => media?.removeEventListener("change", notify);
    },
    () => matches(query),
  );
}
export const useCoarse = () => useMedia(COARSE);
export const usePhone = () => useMedia(PHONE);

/** Apple's number pad has no minus sign, so a field that takes one gets the full keyboard there. */
export const isApple =
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.platform) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
export const numberKeys = (negative: () => boolean): "decimal" | "text" =>
  isApple && negative() ? "text" : "decimal";
