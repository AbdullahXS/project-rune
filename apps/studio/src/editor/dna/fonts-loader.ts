import { useEffect } from "react";
import { fontSource } from "../../features/fonts.ts";

export interface FontRequest {
  family: string;
  weights: readonly number[];
}

/** One Google Fonts CSS URL for the given Google families, or null when empty. */
export function fontsHref(fonts: readonly FontRequest[]): string | null {
  const map = new Map<string, Set<number>>();
  for (const f of fonts) {
    const set = map.get(f.family) ?? new Set<number>();
    for (const w of f.weights) set.add(w);
    map.set(f.family, set);
  }
  if (map.size === 0) return null;
  const parts = [...map.keys()].sort().map((family) => {
    const weights = [...(map.get(family) ?? [])].sort((a, b) => a - b);
    return `family=${family.replaceAll(" ", "+")}:wght@${weights.join(";")}`;
  });
  return `https://fonts.googleapis.com/css2?${parts.join("&")}&display=swap`;
}

/** Loads fonts for specimens in the panel. Idempotent per URL; removed on unmount. */
export function useFontLink(href: string | null): void {
  useEffect(() => {
    if (!href) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = fontSource(href);
    link.dataset.runeDna = "";
    document.head.append(link);
    return () => link.remove();
  }, [href]);
}

export const cssFamily = (family: string, fallback: string): string =>
  `"${family.replaceAll('"', "")}", ${fallback}`;
