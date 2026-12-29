import { useCallback, useState } from "react";

export type Theme = "dark" | "light";
const KEY = "rune.theme";

export function currentTheme(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === "dark" || set === "light") return set;
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const toggle = useCallback(() => {
    const next: Theme = currentTheme() === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    // Also the bars of the browser or the phone around it (theme-init.js sets them at the start).
    const bars = document.querySelector<HTMLMetaElement>("meta[name=theme-color]");
    if (bars) bars.content = next === "light" ? "#ffffff" : "#000000";
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Storage may be unavailable (private mode); the theme still applies for this session.
    }
    setTheme(next);
  }, []);
  return [theme, toggle];
}
