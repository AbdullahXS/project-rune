import { type RuneDocument, validateDocument } from "@rune/document";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getPlatform } from "../../platform/index.ts";
import { WORKSPACES } from "../../workspaces/registry.ts";
import { NewProjectDialog } from "./NewProjectDialog.tsx";
import { entriesFor } from "./new-project-state.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no CSS.escape, which react-aria modals call.
(globalThis as { CSS?: unknown }).CSS ??= { escape: (v: string) => v, supports: () => false };

// Nothing is ever "seen", so gallery previews (checked end to end) are not built here.
(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = class {
  observe() {}
  disconnect() {}
};

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  window.location.hash = "#/";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

const flush = () => act(() => new Promise((r) => setTimeout(r, 30)));

function typeName(value: string) {
  const input = document.querySelector<HTMLInputElement>('input[type="text"], input:not([type])');
  if (!input) throw new Error("no name input");
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const click = (el: Element | null | undefined) => {
  if (!el) throw new Error("element not found");
  act(() => (el as HTMLElement).click());
};

async function open() {
  act(() => root.render(<NewProjectDialog open onClose={() => {}} />));
  await flush();
}

const radio = (value: string) =>
  [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(
    (r) => r.value === value,
  );
const button = (text: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === text);
/** Builders load on demand, so creating can take a few turns. */
async function created(): Promise<RuneDocument> {
  const until = Date.now() + 60_000;
  while (Date.now() < until && !window.location.hash.startsWith("#/p/")) await flush();
  const id = window.location.hash.slice("#/p/".length);
  const stored = await getPlatform().projects.get(id);
  expect(validateDocument(stored).ok).toBe(true);
  return stored as RuneDocument;
}

// Builds whole template projects; a test cut short would go on into the next one.
describe("NewProjectDialog", { timeout: 90_000 }, () => {
  it("offers all kinds of work in groups, and templates that follow the choice", async () => {
    await open();
    const types = document.querySelectorAll('[aria-label="Type of work"] input[type="radio"]');
    expect(types).toHaveLength(WORKSPACES.length);
    for (const { id } of WORKSPACES) {
      click(radio(id));
      await flush();
      const cards = document.querySelectorAll(".template-card");
      expect(cards, id).toHaveLength(entriesFor(id).length + 1);
    }
  });

  it("opens on the kind of work it was asked for", async () => {
    act(() => root.render(<NewProjectDialog open initialWorkspace="logo" onClose={() => {}} />));
    await flush();
    expect(radio("logo")?.checked).toBe(true);
    typeName("Mark");
    click(button("Create"));
    expect((await created()).meta).toMatchObject({ workspace: "logo", kind: "graphic" });
  });

  it("creates a website template with the name prefilled from it", async () => {
    await open();
    click(radio("saas-product"));
    click(button("Create"));
    const doc = await created();
    expect(doc.meta.name).toBe("SaaS product");
    expect(doc.pageOrder).toHaveLength(3);
  });

  it("creates a UI kit without the screens that were unticked", async () => {
    await open();
    click(radio("app"));
    await flush();
    click(radio("ui-banking"));
    await flush();
    const card = [...document.querySelectorAll<HTMLLabelElement>(".np-include")].find(
      (l) => l.textContent === "Card",
    );
    click(card?.querySelector("input"));
    typeName("Harbor");
    click(button("Create"));
    const doc = await created();
    expect(doc.meta).toMatchObject({ name: "Harbor", kind: "ui" });
    expect(doc.pageOrder.map((p) => doc.pages[p]?.name)).toEqual([
      "Home",
      "Send",
      "Activity",
      "Sign in",
    ]);
  });

  it("Blank still creates an empty one-page website", async () => {
    await open();
    typeName("Empty");
    click(button("Create"));
    const doc = await created();
    expect(doc.pageOrder).toHaveLength(1);
    expect(doc.nodes[doc.pages[doc.pageOrder[0] as string]?.rootId as string]?.children).toEqual(
      [],
    );
  });
});
