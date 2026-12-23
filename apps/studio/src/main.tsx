import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { registerServiceWorker } from "./offline/register.ts";
import { getPlatform } from "./platform/index.ts";
import "./ui/styles.css";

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
    .catch((error) => console.error("Unused files could not be cleared", error));
}

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root");
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
