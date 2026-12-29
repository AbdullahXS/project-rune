/** Entry of the client portal. Loaded instead of the app, never alongside it. */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Region } from "../engine/Region.tsx";
import { standInForOffscreenCanvas } from "../platform/web-canvas.ts";
import { watchKeyboard } from "../touch/keyboard.ts";
import { createShareApi } from "./api.ts";
import { Portal } from "./Portal.tsx";
import { takeToken } from "./token.ts";
import "../ui/fonts.ts";
import "../ui/styles.css";
import "../touch/touch.css";

export function boot(container: HTMLElement) {
  standInForOffscreenCanvas();
  const referrer = document.createElement("meta");
  referrer.name = "referrer";
  referrer.content = "no-referrer";
  document.head.append(referrer);
  // A client looks at one project; there is nothing to install.
  document.querySelector("link[rel=manifest]")?.remove();
  watchKeyboard();
  const token = takeToken(window.location, window.history, window.sessionStorage);
  const base = import.meta.env.VITE_API_URL || "/api";
  const api = token ? createShareApi(base, token) : null;
  // A second link opened in the same tab starts over.
  window.addEventListener("hashchange", () => {
    if (!window.location.hash.startsWith("#/share") || window.location.hash.includes("token="))
      window.location.reload();
  });
  createRoot(container).render(
    <StrictMode>
      <Region name="This page">
        <Portal api={api} />
      </Region>
    </StrictMode>,
  );
}
