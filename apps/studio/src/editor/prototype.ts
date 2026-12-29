/** Where the preview begins, and the screen it is shown on. */
import {
  isScreen,
  type Operation,
  type Prototype,
  type RuneDocument,
  startPage,
} from "@rune/document";
import { frameSize } from "../features/projects/doc-html.ts";
import { op } from "./interface/ops.ts";

/** The chosen starting screen, or the page that is open. */
export function previewStart(doc: RuneDocument, activePageId: string): string {
  return (doc.settings.prototype?.startPageId && startPage(doc)) || activePageId;
}

/** Whether the preview begins elsewhere than on the open page. */
export const beginsElsewhere = (doc: RuneDocument, activePageId: string): boolean =>
  isScreen(doc, activePageId) && previewStart(doc, activePageId) !== activePageId;

/** Changes one thing about the prototype. Undefined clears it. */
export function setPrototype(
  doc: RuneDocument,
  patch: { [K in keyof Prototype]?: Prototype[K] | undefined },
): Operation {
  const next = Object.fromEntries(
    Object.entries({ ...doc.settings.prototype, ...patch }).filter(([, v]) => v !== undefined),
  );
  return op("settings.update", { prototype: Object.keys(next).length > 0 ? next : null });
}

/** The size a screen is seen at: that of the device, or its own. */
export function screenSize(doc: RuneDocument, pageId: string): { width: number; height: number } {
  const { width, height } = doc.settings.prototype?.device ?? frameSize(doc, pageId);
  return { width, height };
}
