import { validateDocument } from "@rune/document";
import { TEMPLATES } from "@rune/patterns";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getPlatform } from "../../platform/index.ts";
import { NewProjectDialog } from "./NewProjectDialog.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no CSS.escape, which react-aria modals call.
(globalThis as { CSS?: unknown }).CSS ??= { escape: (v: string) => v, supports: () => false };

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

describe("NewProjectDialog", () => {
  it("lists Blank plus every template with page counts and previews", async () => {
    await open();
    const cards = document.querySelectorAll(".template-card");
    expect(cards).toHaveLength(TEMPLATES.length + 1);
    for (const t of TEMPLATES) {
      expect(document.body.textContent).toContain(t.name);
      expect(document.body.textContent).toContain(t.description);
    }
    expect(document.querySelectorAll("iframe.template-preview-frame")).toHaveLength(
      TEMPLATES.length,
    );
  });

  it("creating from a template stores a valid document and opens the editor", async () => {
    const template = TEMPLATES.find((t) => t.pages.length > 1) ?? TEMPLATES[0];
    if (!template) throw new Error("no template");
    await open();
    typeName("From template");
    const radio = [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(
      (r) => r.value === template.id,
    );
    click(radio);
    const create = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Create project",
    );
    click(create);
    await flush();

    expect(window.location.hash).toMatch(/^#\/p\//);
    const id = window.location.hash.slice("#/p/".length);
    const stored = await getPlatform().projects.get(id);
    const result = validateDocument(stored);
    expect(result.ok).toBe(true);
    const doc = stored as import("@rune/document").RuneDocument;
    expect(doc.meta.name).toBe("From template");
    expect(doc.pageOrder.map((p) => doc.pages[p]?.name)).toEqual(template.pages.map((p) => p.name));
    for (const pid of doc.pageOrder) {
      const rootId = doc.pages[pid]?.rootId as string;
      expect(doc.nodes[rootId]?.children.length).toBeGreaterThan(0);
    }
  });

  it("Blank still creates an empty one-page project", async () => {
    await open();
    typeName("Empty");
    click([...document.querySelectorAll("button")].find((b) => b.textContent === "Create project"));
    await flush();
    const id = window.location.hash.slice("#/p/".length);
    const doc = (await getPlatform().projects.get(id)) as import("@rune/document").RuneDocument;
    expect(doc.pageOrder).toHaveLength(1);
    expect(doc.nodes[doc.pages[doc.pageOrder[0] as string]?.rootId as string]?.children).toEqual(
      [],
    );
  });
});
