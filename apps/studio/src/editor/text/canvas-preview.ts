/** Shows a look on the canvas while a choice is only considered. Nothing is stored. */
import type { StyleProps } from "@rune/document";
import { fontSource } from "../../features/fonts.ts";
import { cssFamily, fontsHref } from "../dna/fonts-loader.ts";
import { forcedCss } from "../inspector/live-element.ts";
import type { Family } from "./fonts.ts";

const frames = () =>
  [...document.querySelectorAll<HTMLIFrameElement>("iframe.canvas-frame")].flatMap(
    (f) => f.contentDocument ?? [],
  );

const ID = "rune-text-preview";

function write(css: string) {
  for (const doc of frames()) {
    const old = doc.getElementById(ID);
    if (!css) {
      old?.remove();
      continue;
    }
    const style = old ?? doc.createElement("style");
    style.id = ID;
    style.textContent = css;
    // Last in the head, after the element's own rules.
    doc.head.append(style);
  }
}

export const endPreview = () => write("");

export function previewLooks(looks: readonly { nodeId: string; look: StyleProps }[]): void {
  write(looks.map((l) => forcedCss(l.nodeId, l.look)).join("\n"));
}

export function previewFamily(nodeIds: readonly string[], family: Family): void {
  const href =
    family.source === "google"
      ? fontsHref([{ family: family.family, weights: family.weights }])
      : null;
  for (const doc of frames()) {
    if (!href || doc.querySelector(`link[data-family="${family.family}"]`)) continue;
    const link = doc.createElement("link");
    link.rel = "stylesheet";
    link.href = fontSource(href);
    link.dataset.family = family.family;
    doc.head.append(link);
  }
  write(
    nodeIds
      .map((id) => {
        const cls = `.r-${CSS.escape(id)}`;
        return `${cls}${cls}${cls}${cls}{font-family:${cssFamily(family.family, family.fallback)}}`;
      })
      .join("\n"),
  );
}
