/** What the parts of touch input share: the pen, the hand, and picking more than one. */
import { createStore, useStore } from "zustand";

interface TouchState {
  /** A tap adds to the selection or takes from it, as a click with Shift does. */
  adding: boolean;
  /** There has been a pen: fingers no longer draw, and a hand on the screen is only resting. */
  pen: boolean;
}
export const touchState = createStore<TouchState>(() => ({ adding: false, pen: false }));
export const useTouchState = <T>(pick: (s: TouchState) => T): T => useStore(touchState, pick);

/** Until when touches belong to the hand that holds the pen. */
let resting = Number.NEGATIVE_INFINITY;
let down = false;
const REST = 500;
/** Every event of a pen goes through here, hovering too. */
export function penEvent(e: PointerEvent): void {
  if (e.type === "pointerdown") down = true;
  else if (e.type === "pointerup" || e.type === "pointercancel") down = false;
  resting = performance.now() + REST;
  if (down && !touchState.getState().pen) touchState.setState({ pen: true });
}
export const isWriting = () => down;
/** A palm: laid down while the pen writes, or far wider than a fingertip. */
export const isResting = (e: PointerEvent): boolean =>
  touchState.getState().pen &&
  (down || performance.now() < resting || Math.max(e.width, e.height) > 70);

/** Keeps the pointer on an element, where the browser still knows the pointer. */
export function hold(el: Element, pointerId: number): void {
  try {
    el.setPointerCapture?.(pointerId);
  } catch {
    // Pressed in another document (a frame of the canvas), or already lifted.
  }
}
