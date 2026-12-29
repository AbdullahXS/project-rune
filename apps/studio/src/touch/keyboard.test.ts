import { beforeEach, expect, it, vi } from "vitest";
import { watchKeyboard } from "./keyboard.ts";

/** A phone of 800 px whose keyboard can be opened. */
const seen = Object.assign(new EventTarget(), { height: 800, offsetTop: 0, scale: 1 });
Object.defineProperty(window, "visualViewport", { value: seen, configurable: true });
Object.defineProperty(document.documentElement, "clientHeight", { value: 800 });
window.scrollTo = vi.fn();
watchKeyboard();

const root = document.documentElement;
const show = (height: number, scale = 1) => {
  Object.assign(seen, { height, scale });
  seen.dispatchEvent(new Event("resize"));
};
beforeEach(() => show(800));

it("tells the styles how much of the window the keyboard takes", () => {
  show(460);
  expect(root.style.getPropertyValue("--keyboard")).toBe("340px");
  expect(root.hasAttribute("data-keyboard")).toBe(true);
  show(800);
  expect(root.style.getPropertyValue("--keyboard")).toBe("");
  expect(root.hasAttribute("data-keyboard")).toBe(false);
});

it("takes neither the bars of the browser nor a zoomed page for a keyboard", () => {
  show(730);
  expect(root.style.getPropertyValue("--keyboard")).toBe("");
  show(400, 2);
  expect(root.style.getPropertyValue("--keyboard")).toBe("");
});

it("brings the field into sight that the keyboard would cover", async () => {
  document.body.innerHTML = "<input>";
  const input = document.querySelector("input") as HTMLInputElement;
  input.getBoundingClientRect = () => new DOMRect(0, 600, 100, 40);
  input.scrollIntoView = vi.fn();
  input.focus();
  show(460);
  await vi.waitFor(() => expect(input.scrollIntoView).toHaveBeenCalled());
});
