// @vitest-environment jsdom
import { commit, createDocument, type Operation, type Role, sequentialIds } from "@rune/document";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { EditorStoreContext, useEditor } from "../store-context.tsx";
import { ObjectRules } from "./ObjectRules.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});
const op = (type: string, params: Record<string, unknown>) => ({ type, params }) as Operation;

function Panel() {
  const node = useEditor((s) => s.doc.nodes.n_claim0001);
  return node ? <ObjectRules node={node} /> : null;
}

function show(role: Role | undefined, least: string | null) {
  const doc = createDocument({ name: "Brand", ids: sequentialIds() });
  const made = commit(
    doc,
    [
      op("node.insert", {
        parentId: doc.pages[doc.pageOrder[0] as string]?.rootId,
        node: {
          type: "section",
          children: [{ type: "text", id: "n_claim0001", props: { text: "Fresh" } }],
        },
      }),
      op("node.setRules", { nodeId: "n_claim0001", rules: { lines: 2 } }),
      op("settings.keepRules", { role: least }),
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  const store = createEditorStore({
    doc: made.doc,
    role,
    save: async () => {},
    autosaveMs: 1_000_000,
  });
  act(() =>
    root.render(
      <EditorStoreContext.Provider value={store}>
        <Panel />
      </EditorStoreContext.Provider>,
    ),
  );
  return store;
}
const chooser = () =>
  document.querySelector<HTMLSelectElement>(
    'select[aria-label="Who changes rules in this project"]',
  );
const kept = () => document.querySelector<HTMLFieldSetElement>("fieldset.rule-set");

it("someone below the chosen role sees the rules, and who changes them", () => {
  const store = show("creator", "manager");
  expect(document.body.textContent).toContain("Only managers and above can change rules here.");
  expect(kept()?.disabled).toBe(true);
  expect(chooser()).toBeNull();
  const tried = store
    .getState()
    .dispatch([op("node.setRules", { nodeId: "n_claim0001", rules: null })], { label: "x" });
  expect(tried.ok).toBe(false);
  expect(store.getState().refusal).toBe("Only managers and above can change rules here.");
});

it("offers roles up to one's own, and gives the rules to one of them", () => {
  const store = show("manager", null);
  const select = chooser() as HTMLSelectElement;
  expect([...select.options].map((o) => o.text)).toEqual([
    "Everyone who can edit",
    "Members",
    "Managers and above",
  ]);
  act(() => {
    select.value = "manager";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(store.getState().doc.settings.rulesBy).toBe("manager");
  expect(kept()?.disabled).toBe(false);
});

it("a project of one's own has nobody to choose", () => {
  show(undefined, "owner");
  expect(chooser()).toBeNull();
  expect(kept()?.disabled).toBe(false);
});
