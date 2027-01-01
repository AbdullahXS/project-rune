import { isTauri } from "@tauri-apps/api/core";
import { reportError } from "../engine/errors.ts";
import { watchNotices } from "../features/notices/push.ts";

/** The web app works offline after one visit. The desktop app ships its files with it. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || isTauri() || !("serviceWorker" in navigator)) return;
  watchNotices();
  const register = () => {
    navigator.serviceWorker.register("/sw.js").catch((error) => reportError(error, "offline"));
  };
  // This code is loaded on demand, so the page has often finished loading by now.
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}
