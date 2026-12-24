/** The app itself: Studio and the organisation area. */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installErrorHandlers, reportError } from "../engine/errors.ts";
import { startPerformance } from "../engine/performance.ts";
import { registerServiceWorker } from "../offline/register.ts";
import { getPlatform } from "../platform/index.ts";
import "../ui/appearance.ts";
import "../ui/fonts.ts";
import "../ui/styles.css";
import "../ui/appearance.css";
import { App } from "./App.tsx";

export function start(container: HTMLElement) {
  installErrorHandlers();
  startPerformance();
  registerServiceWorker();

  // Once, on arriving at the projects list: no editor has unsaved references at this point.
  // Files the clipboard can still paste are kept.
  if (window.location.hash.replace(/^#\/?/, "") === "") {
    let clipboard = "";
    try {
      clipboard = localStorage.getItem("rune.clipboard") ?? "";
    } catch {}
    getPlatform()
      .blobs.collectGarbage(clipboard.match(/[a-f0-9]{64}/g) ?? [])
      .catch((error) => reportError(error, "cleanup"));
  }

  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
