/** Puts a contact form on the page being edited (ADR-0035). */
import { DEFAULT_FORM } from "@rune/document";
import { centrePlacement, insertNode } from "../editor/insert.ts";
import type { EditorStore } from "../store/editor-store.ts";

export const insertForm = (store: EditorStore): string | null =>
  insertNode(store, "frame", centrePlacement(store, "frame"), {
    label: "Contact form",
    props: { form: structuredClone(DEFAULT_FORM) },
  });
