import { afterEach, expect, it, vi } from "vitest";
import { pinchAsWheel } from "./web-pinch.ts";

afterEach(() => vi.unstubAllGlobals());

const gesture = (type: string, scale: number) =>
  Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
    scale,
    clientX: 40,
    clientY: 30,
  });

function heard() {
  const wheels: WheelEvent[] = [];
  const listen = (e: Event) => void wheels.push(e as WheelEvent);
  document.addEventListener("wheel", listen);
  return { wheels, stop: () => document.removeEventListener("wheel", listen) };
}

it("turns a pinch of Safari into the wheel other browsers send", () => {
  vi.stubGlobal("GestureEvent", class {});
  const { wheels, stop } = heard();
  const off = pinchAsWheel(document);
  const start = gesture("gesturestart", 1);
  document.body.dispatchEvent(start);
  expect(start.defaultPrevented).toBe(true);
  document.body.dispatchEvent(gesture("gesturechange", 1.5));
  document.body.dispatchEvent(gesture("gesturechange", 3));
  // The whole of it is three times as large, however many steps it took.
  const zoom = wheels.reduce((z, e) => z * Math.exp(-e.deltaY / 100), 1);
  expect(zoom).toBeCloseTo(3);
  expect(wheels.map((e) => [e.ctrlKey, e.clientX, e.clientY])).toEqual([
    [true, 40, 30],
    [true, 40, 30],
  ]);
  off();
  document.body.dispatchEvent(gesture("gesturechange", 4));
  expect(wheels).toHaveLength(2);
  stop();
});

it("does nothing where there are no such events", () => {
  const { wheels, stop } = heard();
  pinchAsWheel(document);
  document.body.dispatchEvent(gesture("gesturechange", 2));
  expect(wheels).toHaveLength(0);
  stop();
});
