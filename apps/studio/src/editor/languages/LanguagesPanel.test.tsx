// @vitest-environment jsdom
import { commit, createDocument, type Operation, sayings, sequentialIds } from "@rune/document";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createEditorStore, shownDoc } from "../../store/editor-store.ts";
import { EditorStoreContext } from "../store-context.tsx";
import { toCsv } from "./exchange.ts";
import { LanguagesPanel } from "./LanguagesPanel.tsx";

const { files } = vi.hoisted(() => ({ files: { open: vi.fn(), save: vi.fn() } }));
vi.mock("../../platform/index.ts", () => ({ getPlatform: () => ({ files }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no CSS.escape, which react-aria modals call.
(globalThis as { CSS?: unknown }).CSS ??= { escape: (v: string) => v, supports: () => false };

const op = (type: string, params: Record<string, unknown>) => ({ type, params }) as Operation;
let root: Root;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

function open(...more: Operation[]) {
  const doc = createDocument({ name: "Bakery", ids: sequentialIds() });
  const made = commit(
    doc,
    [
      op("node.insert", {
        parentId: doc.pages[doc.pageOrder[0] as string]?.rootId,
        node: {
          type: "section",
          children: [
            { type: "heading", id: "n_title0001", props: { text: "Good bread", level: 1 } },
            { type: "text", id: "n_text00001", props: { text: "Since 1920" } },
          ],
        },
      }),
      ...more,
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  const store = createEditorStore({ doc: made.doc, save: async () => {}, autosaveMs: 1_000_000 });
  act(() =>
    root.render(
      <EditorStoreContext.Provider value={store}>
        <LanguagesPanel onClose={() => {}} />
      </EditorStoreContext.Provider>,
    ),
  );
  return store;
}
const german = op("language.set", { lang: "de" });
const labelled = (label: string) =>
  [...document.querySelectorAll("label")]
    .find((l) => l.textContent?.startsWith(label))
    ?.querySelector("select") as HTMLSelectElement;
const pick = (select: HTMLSelectElement, value: string) =>
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
const field = (source: string) =>
  document.querySelector(`textarea[aria-label="German: ${source}"]`) as HTMLTextAreaElement;
const type = (area: HTMLTextAreaElement, text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, text);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });
const leave = (area: HTMLTextAreaElement) =>
  act(() => area.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent)?.trim() === name,
  ) as HTMLButtonElement;
const press = (name: string) => act(async () => button(name).click());

it("adds a language and lists what is not said in it", () => {
  const store = open();
  expect(document.querySelector("textarea")).toBeNull();
  pick(labelled("Add a language"), "de");
  expect(store.getState().doc.languages?.list).toEqual([{ lang: "de" }]);
  expect(document.querySelectorAll("textarea")).toHaveLength(2);

  const area = field("Good bread");
  type(area, "Gutes Brot");
  leave(area);
  expect(shownDoc({ doc: store.getState().doc, lang: "de" }).nodes.n_title0001).toMatchObject({
    props: { text: "Gutes Brot" },
  });
  expect(store.getState().doc.nodes.n_title0001).toMatchObject({ props: { text: "Good bread" } });
  expect(document.querySelectorAll("textarea")).toHaveLength(1);
});

it("keeps what is typed when the window closes, and nothing when nothing was", () => {
  const store = open(german);
  const before = store.getState().doc;
  leave(field("Good bread"));
  expect(store.getState().doc).toBe(before);
  type(field("Since 1920"), "Seit 1920");
  act(() => root.render(null));
  expect(sayings(store.getState().doc, "de").map((s) => s.said?.text)).toEqual([
    undefined,
    "Seit 1920",
  ]);
});

it("a text that changed is out of date until somebody says otherwise", async () => {
  const store = open(
    german,
    op("language.translate", {
      lang: "de",
      texts: {
        n_title0001: { words: { text: "Gutes Brot", of: "Fine bread" } },
        n_text00001: { words: { text: "Seit 1920", of: "Since 1920" } },
      },
    }),
  );
  expect(document.querySelectorAll("textarea")).toHaveLength(1);
  // Looking at it does not make it right.
  leave(field("Good bread"));
  expect(document.querySelectorAll("textarea")).toHaveLength(1);
  await press("Still right");
  expect(document.querySelectorAll("textarea")).toHaveLength(0);
  expect(sayings(store.getState().doc, "de").every((s) => s.state === "done")).toBe(true);
});

it("reads the file of a translator and says what happened", async () => {
  const store = open(german);
  const text = toCsv(store.getState().doc, "de").replace(
    '"Good bread",""',
    '"Good bread","Gutes Brot"',
  );
  files.open.mockResolvedValue({
    name: "Bakery de.csv",
    size: text.length,
    text: async () => text,
  });
  await press("Read file");
  expect(document.querySelector("[role=status]")?.textContent).toBe("1 text read.");
  files.open.mockResolvedValue({ name: "x.xlf", size: 3, text: async () => "no" });
  await press("Read file");
  expect(document.querySelector("[role=alert]")?.textContent).toBe("This is not an XLIFF file.");
  files.open.mockResolvedValue({ name: "x.csv", size: 21 * 1024 * 1024, text: vi.fn() });
  await press("Read file");
  expect(document.querySelector("[role=alert]")?.textContent).toMatch(/larger than 20 MB/);
});

it("links for visitors lead to each language and need no translation", async () => {
  const store = open(german, op("language.set", { lang: "ar" }));
  await press("Add links for visitors");
  const links = Object.values(store.getState().doc.nodes).flatMap((n) =>
    n.type === "link" ? [[n.props.text, n.props.href]] : [],
  );
  expect(links).toEqual([
    ["English", "/en/"],
    ["Deutsch", "/de/"],
    ["العربية", "/ar/"],
  ]);
  expect(sayings(store.getState().doc, "de")).toHaveLength(2);
  expect(button("Add links for visitors")).toBeUndefined();
});

it("removes a language with its words, and undo brings both back", async () => {
  const store = open(
    german,
    op("language.translate", {
      lang: "de",
      texts: { n_title0001: { words: { text: "Gutes Brot" } } },
    }),
  );
  const { languages } = store.getState().doc;
  await press("Remove German");
  expect(store.getState().doc.languages).toBeUndefined();
  act(() => store.getState().undo());
  expect(store.getState().doc.languages).toEqual(languages);
});
