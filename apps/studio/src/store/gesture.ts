/**
 * One drag in a panel is one undo step, however long it takes, and Escape takes it back.
 * Only drags that begin on the editor's own controls are watched; the canvas has its own rules.
 */
const CONTROLS = ".panel-right, .ct-popover, [data-gesture]";

let count = 0;
let held: { id: string; cancelled: boolean; undo: (() => void) | null } | null = null;

/** The drag that is going on, for the store's `dispatch`. */
export const currentGesture = () => held;

let down = false;
/** Something is being dragged or drawn, on the canvas too. */
export const pointerDown = () => down;

if (typeof window !== "undefined") {
  const set = (on: boolean) => () => {
    down = on;
  };
  window.addEventListener("pointerdown", set(true), true);
  for (const type of ["pointerup", "pointercancel", "blur"])
    window.addEventListener(type, set(false), true);
  window.addEventListener(
    "pointerdown",
    (e) => {
      const on = e.target instanceof Element && e.target.closest(CONTROLS);
      held = on ? { id: `gesture${++count}`, cancelled: false, undo: null } : null;
    },
    true,
  );
  const end = () => {
    held = null;
  };
  window.addEventListener("pointerup", end, true);
  window.addEventListener("pointercancel", end, true);
  window.addEventListener("blur", end);
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || !held?.undo) return;
      e.preventDefault();
      e.stopPropagation();
      held.undo();
      held.undo = null;
      held.cancelled = true;
    },
    true,
  );
}
