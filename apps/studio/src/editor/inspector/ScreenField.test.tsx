// @vitest-environment jsdom
import { commit, createDocument, type Operation, sequentialIds } from "@rune/document";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { EditorStoreContext } from "../store-context.tsx";
import { LinkField } from "./LinkField.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no CSS.escape, which react-aria calls.
(globalThis as { CSS?: unknown }).CSS ??= { escape: (v: string) => v, supports: () => false };

let root: Root;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

function show(kind: "ui" | "website", value: string, empty?: string, overlay = false) {
  const start = createDocument({ name: "App", kind, ids: sequentialIds() });
  const made = commit(
    start,
    [
      {
        type: "page.add",
        params: { pageId: "p_lisbon001", name: "Lisbon", slug: "lisbon", rootId: "n_lisbon001" },
      } as Operation,
      ...(overlay
        ? [
            {
              type: "page.setOverlay",
              params: { pageId: "p_lisbon001", overlay: { position: "bottom" } },
            } as Operation,
          ]
        : []),
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  const store = createEditorStore({ doc: made.doc, save: async () => {}, autosaveMs: 1_000_000 });
  const apply = vi.fn((_next: string) => null);
  act(() =>
    root.render(
      <EditorStoreContext.Provider value={store}>
        <LinkField label="Destination" value={value} empty={empty} apply={apply} />
      </EditorStoreContext.Provider>,
    ),
  );
  return apply;
}
const button = () => document.querySelector("button.sf-button") as HTMLButtonElement;
const field = () => document.querySelector<HTMLInputElement>("input.wf-input");

it("an app names the screen it leads to", () => {
  show("ui", "/lisbon");
  expect(button().textContent).toBe("Lisbon");
  expect(field()).toBeNull();
});

it("says what choosing nothing means", () => {
  show("ui", "", "None");
  expect(button().textContent).toBe("None");
  show("ui", "");
  expect(button().textContent).toBe("Choose…");
});

it("an address outside stays an address, also one of a screen that is gone", () => {
  show("ui", "https://bread.example/");
  expect(button().textContent).toBe("Address");
  expect(field()?.value).toBe("https://bread.example/");
  show("ui", "/porto");
  expect(field()?.value).toBe("/porto");
});

it("offers the screens, and not what opens on top of them", () => {
  show("ui", "/lisbon", undefined, true);
  // The only other screen is the first one, so the overlay is an address like any other.
  expect(button().textContent).toBe("Address");
});

it("a website keeps its addresses", () => {
  show("website", "/lisbon");
  expect(document.querySelector("button.sf-button")).toBeNull();
  expect(field()?.value).toBe("/lisbon");
});
