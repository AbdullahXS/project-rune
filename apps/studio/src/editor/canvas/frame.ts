// Shared by the editor canvas and the template previews: the locked-down iframe shell.
import { APP_FONTS_POLICY } from "../../features/fonts.ts";

// No sandbox attribute: a no-scripts sandbox also blocks the editor's own listeners that React
// attaches to the portal container. Instead the frame document forbids every script via CSP, so
// nothing in page content can execute, while the parent (same origin) still drives it.
const FRAME_CSP = [
  "default-src 'none'",
  "script-src 'none'",
  `style-src 'unsafe-inline' https://fonts.googleapis.com ${APP_FONTS_POLICY}`,
  `font-src https://fonts.gstatic.com ${APP_FONTS_POLICY} data: blob:`,
  "img-src data: blob:",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");
export const FRAME_SHELL = `<!doctype html><html data-rune-shell="1"><head><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"></head><body></body></html>`;

/** Finds or creates a `<style>`/`<link>` with a stable id in the frame's head. */
export function upsert<K extends "style" | "link">(doc: Document, tag: K, id: string) {
  let el = doc.getElementById(id) as HTMLElementTagNameMap[K] | null;
  if (!el) {
    el = doc.createElement(tag);
    el.id = id;
    doc.head.append(el);
  }
  return el;
}
