import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchHeldFingers } from "./hold.ts";

watchHeldFingers();
let row: HTMLElement;
const menu = vi.fn((e: Event) => e.preventDefault());
const at = (type: string, x = 10, y = 10, pointerType = "touch") =>
  row.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      isPrimary: true,
      pointerType,
      clientX: x,
      clientY: y,
    }),
  );

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = "<div></div>";
  row = document.body.firstElementChild as HTMLElement;
  row.addEventListener("contextmenu", menu);
  menu.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

it("a held finger opens the menu of a row", () => {
  at("pointerdown");
  vi.advanceTimersByTime(600);
  expect(menu).toHaveBeenCalledOnce();
});
it("scrolling, a short tap and a mouse do not", () => {
  at("pointerdown");
  at("pointermove", 10, 40);
  vi.advanceTimersByTime(600);
  at("pointerdown");
  at("pointerup");
  vi.advanceTimersByTime(600);
  at("pointerdown", 10, 10, "mouse");
  vi.advanceTimersByTime(600);
  expect(menu).not.toHaveBeenCalled();
});
