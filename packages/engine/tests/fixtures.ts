import { type RuneDocument, sequentialIds } from "@rune/document";
import { createFromTemplate } from "@rune/patterns";
import { createGraphicProject } from "@rune/patterns/graphic";
import { createUiProject } from "@rune/patterns/ui";

export const graphic = (id: string): RuneDocument =>
  createGraphicProject(id, { name: "t", ids: sequentialIds() });
export const ui = (id: string): RuneDocument =>
  createUiProject(id, { name: "t", ids: sequentialIds() });
export const site = (id: string): RuneDocument =>
  createFromTemplate(id, { name: "t", ids: sequentialIds() });
