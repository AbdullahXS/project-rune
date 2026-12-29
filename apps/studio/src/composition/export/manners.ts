/**
 * An export shares the page and the graphics chip with the person who goes on working. Between two
 * frames it waits while something is being dragged, typed or played, but never for long.
 */

/** Milliseconds a hand is taken to be busy after it last moved something. */
const CALM = 250;
/** The longest one frame waits. */
const LONGEST = 500;

let last = Number.NEGATIVE_INFINITY;
let held = false;
let playing = false;
/** The preview runs: it needs the graphics chip more than the export does. */
export const setPlaying = (on: boolean) => {
  playing = on;
};

const now = () => performance.now();
const busy = () => !document.hidden && (held || playing || now() - last < CALM);

/** Starts watching; the returned function stops it. */
export function watchHands(): () => void {
  const touch = (event: Event) => {
    last = now();
    if (event.type === "pointerdown") held = true;
    if (event.type === "pointerup" || event.type === "pointercancel") held = false;
  };
  const kinds = ["pointerdown", "pointerup", "pointercancel", "wheel", "keydown"];
  for (const kind of kinds) {
    window.addEventListener(kind, touch, { capture: true, passive: true });
  }
  return () => {
    for (const kind of kinds) window.removeEventListener(kind, touch, { capture: true });
    held = false;
    last = Number.NEGATIVE_INFINITY;
  };
}

export async function giveWay(): Promise<void> {
  const until = now() + LONGEST;
  while (busy() && now() < until) await new Promise((done) => setTimeout(done, 30));
}
