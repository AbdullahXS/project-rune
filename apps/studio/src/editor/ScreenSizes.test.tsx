// @vitest-environment jsdom
import { createDocument } from "@rune/document";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createEditorStore, type EditorStore, viewportWidth } from "../store/editor-store.ts";
import ScreenSizes from "./ScreenSizes.tsx";
import { EditorStoreContext } from "./store-context.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let store: EditorStore;
const onClose = vi.fn();
beforeEach(() => {
  // The test browser lacks it; the ids here need no escaping.
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  onClose.mockClear();
  store = createEditorStore({ doc: createDocument({ name: "T" }), save: async () => {} });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root.render(
      <EditorStoreContext value={store}>
        <ScreenSizes onClose={onClose} />
      </EditorStoreContext>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const field = (name: string) =>
  [...document.querySelectorAll("label")]
    .find((l) => l.textContent?.includes(name))!
    .querySelector("input")!;
const type = (name: string, value: string) =>
  act(() => {
    const input = field(name);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const save = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Save")!;
const sizes = () => store.getState().doc.settings.breakpoints;

it("changes both widths in one step, which undo takes back", () => {
  expect(field("Tablet").value).toBe("1024");
  expect(field("Mobile").value).toBe("640");
  type("Tablet", "700");
  type("Mobile", "500");
  act(() => save().click());
  expect(sizes()).toEqual({ tablet: 700, mobile: 500 });
  expect(onClose).toHaveBeenCalled();
  act(() => store.getState().undo());
  expect(sizes()).toEqual({ tablet: 1024, mobile: 640 });
});

it("does not take widths that no screen could have", () => {
  for (const [tablet, mobile] of [
    ["1500", "640"],
    ["700", "700"],
    ["900", "300"],
    ["", "640"],
  ] as const) {
    type("Tablet", tablet);
    type("Mobile", mobile);
    expect(save().disabled, `${tablet} and ${mobile}`).toBe(true);
    expect(document.querySelector('[role="alert"]')?.textContent).toBeTruthy();
  }
});

it("shows each screen at a width where its own changes apply", () => {
  const at = (tablet: number, mobile: number) => {
    const { doc } = store.getState();
    const changed = { ...doc, settings: { ...doc.settings, breakpoints: { tablet, mobile } } };
    return (["desktop", "tablet", "mobile"] as const).map((v) => viewportWidth(changed, v));
  };
  expect(at(1024, 640)).toEqual([1440, 834, 390]);
  expect(at(700, 500)).toEqual([1440, 700, 390]);
  expect(at(1200, 900)).toEqual([1440, 901, 390]);
  expect(at(1024, 350)).toEqual([1440, 834, 350]);
});
