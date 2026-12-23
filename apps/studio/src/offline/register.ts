import { isTauri } from "@tauri-apps/api/core";
import { reportError } from "../engine/errors.ts";

/** The web app works offline after one visit. The desktop app ships its files with it. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || isTauri() || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((error) => reportError(error, "offline"));
  });
}
