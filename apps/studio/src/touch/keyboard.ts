/**
 * The on-screen keyboard lies over the page without the page being told. `--keyboard` is the height
 * it takes at the bottom of the window: the app and its dialogs end above it (touch.css), and what
 * is being typed in is brought into sight.
 */

/** Smaller changes are the bars of the browser. */
const LEAST = 120;

const typing = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    el.tagName === "TEXTAREA" ||
    (el.tagName === "INPUT" &&
      !["button", "checkbox", "color", "file", "radio", "range", "submit"].includes(
        (el as HTMLInputElement).type,
      )));

/** Scrolls what is typed in into the part of the window above the keyboard. */
function reveal(): void {
  const el = document.activeElement;
  if (!typing(el)) return;
  const v = window.visualViewport;
  const r = el.getBoundingClientRect();
  const bottom = v ? v.offsetTop + v.height : window.innerHeight;
  if (r.top < 0 || r.bottom > bottom - 8) el.scrollIntoView({ block: "center" });
}

export function watchKeyboard(): void {
  const v = window.visualViewport;
  if (!v) return;
  const root = document.documentElement;
  let height = 0;
  const measure = () => {
    // Somebody who zoomed the page sees part of it; that is not a keyboard.
    const free = v.scale > 1.05 ? 0 : Math.round(root.clientHeight - v.height);
    const next = free > LEAST ? free : 0;
    if (next === height) return;
    const opened = height === 0;
    height = next;
    if (next) root.style.setProperty("--keyboard", `${next}px`);
    else root.style.removeProperty("--keyboard");
    root.toggleAttribute("data-keyboard", next > 0);
    // Safari moves the window up for the keyboard; the app now makes room by itself.
    window.scrollTo(0, 0);
    if (next && opened) requestAnimationFrame(reveal);
    window.dispatchEvent(new Event("rune-keyboard"));
  };
  v.addEventListener("resize", measure);
  document.addEventListener("focusin", () => {
    if (height) requestAnimationFrame(reveal);
  });
}
