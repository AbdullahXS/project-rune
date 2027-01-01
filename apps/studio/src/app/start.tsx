/** The app itself: Studio and the organisation area. */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { foundLinked } from "../api/server.ts";
import { installErrorHandlers, reportError } from "../engine/errors.ts";
import { startPerformance } from "../engine/performance.ts";
import { beginEntries } from "../entries/index.ts";
import { registerServiceWorker } from "../offline/register.ts";
import { getPlatform } from "../platform/index.ts";
import { standInForOffscreenCanvas } from "../platform/web-canvas.ts";
import { pinchAsWheel } from "../platform/web-pinch.ts";
import { namedOnDevice } from "../store/leftover.ts";
import { watchHeldFingers } from "../touch/hold.ts";
import { watchKeyboard } from "../touch/keyboard.ts";
import "../ui/appearance.ts";
import "../ui/fonts.ts";
import "../ui/styles.css";
import "../ui/appearance.css";
import "../touch/touch.css";
import { App } from "./App.tsx";

export function start(container: HTMLElement) {
  installErrorHandlers();
  standInForOffscreenCanvas();
  pinchAsWheel(document);
  startPerformance();
  registerServiceWorker();
  watchKeyboard();
  watchHeldFingers();

  // Once, on arriving at the projects list: no editor has unsaved references at this point.
  // Files of changes that could not be stored, and those the clipboard can still paste, are kept.
  if (window.location.hash.replace(/^#\/?/, "") === "") {
    getPlatform()
      .blobs.collectGarbage(namedOnDevice().keys())
      .then(({ unreadable }) => {
        if (unreadable.length === 0) return;
        const what = unreadable.join(", ");
        reportError(new Error(`Unused files stay, as this cannot be read: ${what}`), "cleanup");
      })
      .catch((error) => reportError(error, "cleanup"));
  }

  // Somebody whose projects have a copy on a server keeps their way to it.
  getPlatform()
    .projects.list()
    .then((all) => all.some((p) => p.cloud) && foundLinked())
    .catch((error) => reportError(error, "projects"));

  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  beginEntries(reportError);
}
