/**
 * One drag in a panel is one undo step, however long it takes, and Escape takes it back.
 * Only drags that begin on the editor's own controls are watched; the canvas has its own rules.
 */
const CONTROLS = ".panel-right, .ct-popover, [data-gesture]";

let count = 0;
let held: { id: string; cancelled: boolean; undo: (() => void) | null } | null = null;

/** The drag that is going on, for the store's `dispatch`. */
export const currentGesture = () => held;

const down = new Set<EventTarget>();
/** Something is being dragged or drawn, on the canvas too. */
export const pointerDown = () => down.size > 0;

/** The frames of the canvas are windows of their own: what is pressed there is not heard here. */
export function watchPointer(target: EventTarget): () => void {
  const press = () => void down.add(target);
  const release = (e?: Event) => {
    // A field that loses the keyboard is heard here as well; that ends no drag.
    if (e?.type === "blur" && e.target !== target) return;
    down.delete(target);
    // Let go outside the frame it began in.
    if (target === window && e && e.type !== "blur") down.clear();
  };
  const ends = ["pointerup", "pointercancel", "blur"];
  target.addEventListener("pointerdown", press, true);
  for (const type of ends) target.addEventListener(type, release, true);
  return () => {
    down.delete(target);
    target.removeEventListener("pointerdown", press, true);
    for (const type of ends) target.removeEventListener(type, release, true);
  };
}

/** Words are being typed that the design does not have yet, on the canvas or in a table. */
export const typing = () =>
  document.querySelector(".table-field[data-editing]") !== null ||
  [document, ...[...document.querySelectorAll("iframe")].map((f) => f.contentDocument)].some((d) =>
    d?.querySelector("[data-rune-editing]"),
  );

if (typeof window !== "undefined") {
  watchPointer(window);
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
