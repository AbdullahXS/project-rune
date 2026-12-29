/**
 * The second window. It is opened by the main one and holds nothing of its own: its panels are
 * drawn into it by the main window's React tree, so there is one store, one history and one owner
 * of saving (ADR-0030).
 */
import { createStore } from "zustand";
import { isPhone } from "../platform/device.ts";
import { ITEMS, type Item, placeWindow, type ScreenArea, save, savedFor } from "./saved.ts";

interface Second {
  win: Window | null;
  /** The element in the second window each panel is drawn into. */
  slots: Record<Item, HTMLElement> | null;
  items: readonly Item[];
  workspace: string;
  /** The browser would not open the window. */
  blocked: boolean;
}

export const second = createStore<Second>(() => ({
  win: null,
  slots: null,
  items: [],
  workspace: "",
  blocked: false,
}));

export const isDesktop = () => "__TAURI_INTERNALS__" in window;

const NAME = "rune-panels";
let stop: (() => void) | null = null;

/** Copies the styles of the app into the window and keeps them up to date. */
function mirrorStyles(to: Document): () => void {
  const copies = new Map<Element, Element>();
  const sync = () => {
    const sources = [...document.head.querySelectorAll('style, link[rel="stylesheet"]')];
    for (const [source, copy] of copies) {
      if (sources.includes(source)) continue;
      copy.remove();
      copies.delete(source);
    }
    let after: Element | null = null;
    for (const source of sources) {
      let copy = copies.get(source);
      if (!copy) {
        copy = to.importNode(source, true);
        // Relative to the app, whatever address the new window reports.
        if (source instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = source.href;
        copies.set(source, copy);
      } else if (source.tagName === "STYLE" && copy.textContent !== source.textContent) {
        copy.textContent = source.textContent;
      }
      const at: Element | null = after ? after.nextElementSibling : to.head.firstElementChild;
      if (copy !== at) to.head.insertBefore(copy, at);
      after = copy;
    }
  };
  sync();
  const watch = new MutationObserver(sync);
  watch.observe(document.head, { childList: true, subtree: true, characterData: true });
  return () => watch.disconnect();
}

/** Theme, density, size and the other appearance settings are attributes on the root. */
function mirrorRoot(to: Document): () => void {
  const root = document.documentElement;
  const sync = () => {
    for (const { name } of [...to.documentElement.attributes]) {
      if (!root.hasAttribute(name)) to.documentElement.removeAttribute(name);
    }
    for (const { name, value } of [...root.attributes])
      to.documentElement.setAttribute(name, value);
  };
  sync();
  const watch = new MutationObserver(sync);
  watch.observe(root, { attributes: true });
  return () => watch.disconnect();
}

/**
 * Elements in the second window belong to its own HTMLElement, so `instanceof HTMLElement` written
 * in this window (ours and React Aria's) would call them something else. While the window is open
 * the checks count both.
 */
function shareKinds(other: Window): () => void {
  const ordinary = Function.prototype[Symbol.hasInstance];
  const kinds = [Node, Event];
  for (const kind of kinds) {
    Object.defineProperty(kind, Symbol.hasInstance, {
      configurable: true,
      value(this: { name: string }, value: unknown) {
        if (ordinary.call(this, value)) return true;
        const twin = (other as unknown as Record<string, unknown>)[this.name];
        return typeof twin === "function" && ordinary.call(twin, value);
      },
    });
  }
  return () => {
    for (const kind of kinds)
      delete (kind as { [Symbol.hasInstance]?: unknown })[Symbol.hasInstance];
  };
}

/** Dragging a value or a handle listens on this window: a drag in the other one is passed on. */
function passDrags(other: Window): void {
  let down = false;
  const pass = (e: PointerEvent) => {
    if (down) window.dispatchEvent(new PointerEvent(e.type, e));
  };
  other.addEventListener(
    "pointerdown",
    () => {
      down = true;
    },
    true,
  );
  other.addEventListener("pointermove", pass);
  for (const type of ["pointerup", "pointercancel"] as const) {
    other.addEventListener(type, (e) => {
      pass(e);
      down = false;
    });
  }
}

/** Menus and tooltips are placed by this window's measures; one that ends up outside is moved in. */
function keepInView(other: Window): () => void {
  const fit = () => {
    for (const el of other.document.querySelectorAll<HTMLElement>(".popover, .tooltip")) {
      el.style.translate = "";
      const box = el.getBoundingClientRect();
      const move = (from: number, to: number, room: number) =>
        from < 4 ? 4 - from : to > room - 4 ? Math.max(4 - from, room - 4 - to) : 0;
      const x = move(box.left, box.right, other.innerWidth);
      const y = move(box.top, box.bottom, other.innerHeight);
      if (x || y) el.style.translate = `${x}px ${y}px`;
    }
  };
  let asked = 0;
  const watch = new MutationObserver(() => {
    if (asked) return;
    asked = other.requestAnimationFrame(() => {
      asked = 0;
      fit();
    });
  });
  watch.observe(other.document.body, { childList: true, subtree: true });
  return () => watch.disconnect();
}

const screenArea = (): ScreenArea => {
  const s = window.screen as Screen & {
    availLeft?: number;
    availTop?: number;
    isExtended?: boolean;
  };
  return {
    left: s.availLeft ?? 0,
    top: s.availTop ?? 0,
    width: s.availWidth || 1280,
    height: s.availHeight || 800,
    extended: s.isExtended === true,
  };
};

function remember(win: Window): void {
  const { workspace } = second.getState();
  // A minimised window reports a place far outside every screen.
  if (win.closed || !win.innerWidth || win.screenX <= -30000) return;
  save(workspace, {
    rect: { x: win.screenX, y: win.screenY, width: win.innerWidth, height: win.innerHeight },
  });
}

/** Commits what is being typed there: a field keeps its value until it loses the focus. */
function settle(win: Window): void {
  (win.document.activeElement as HTMLElement | null)?.blur();
}

/** Opens the window for the workspace. False when the browser refused. */
function open(workspace: string): boolean {
  const rect = placeWindow(savedFor(workspace).rect, screenArea());
  const win = window.open(
    "",
    NAME,
    `popup,left=${rect.x},top=${rect.y},width=${rect.width},height=${rect.height}`,
  );
  if (!win) {
    second.setState({ blocked: true });
    return false;
  }
  const doc = win.document;
  // A window left over from a page that died is taken over.
  doc.head.replaceChildren();
  doc.body.replaceChildren();
  doc.title = "Rune";
  const base = doc.createElement("base");
  base.href = document.baseURI;
  const root = doc.createElement("div");
  root.className = "editor aside-window";
  const bar = doc.createElement("div");
  bar.className = "aside-bar-slot";
  const panels = doc.createElement("div");
  panels.className = "aside-panels";
  const slots = Object.fromEntries(
    ITEMS.map((item) => {
      const slot = doc.createElement("div");
      slot.className = `workspace aside-slot aside-${item}${item === "timeline" ? " comp-ws" : ""}`;
      return [item, slot];
    }),
  ) as unknown as Record<Item, HTMLElement>;
  panels.append(...Object.values(slots));
  root.append(bar, panels);
  doc.body.append(root);

  const off = [mirrorStyles(doc), mirrorRoot(doc), shareKinds(win), keepInView(win)];
  doc.head.prepend(base);
  passDrags(win);
  // Something dropped where nothing takes it would open in place of the panels.
  win.addEventListener("dragover", (e) => {
    if (e.defaultPrevented || !e.dataTransfer) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "none";
  });
  const leaving = () => {
    settle(win);
    remember(win);
    // Gone, or only about to: looked at once the event is over.
    setTimeout(() => win.closed && closed(), 0);
  };
  win.addEventListener("beforeunload", leaving);
  win.addEventListener("pagehide", leaving);
  win.addEventListener("resize", () => remember(win));
  // A moved window says nothing, so its place is read now and then.
  const look = window.setInterval(() => (win.closed ? closed() : remember(win)), 400);
  off.push(() => window.clearInterval(look));
  if (isDesktop()) off.push(desktopClosing());
  stop = () => {
    for (const end of off) end();
    stop = null;
  };
  save(workspace, { open: true });
  second.setState({ win, slots, blocked: false });
  win.focus();
  return true;
}

/** The app says when its window is being closed, before it is gone. */
function desktopClosing(): () => void {
  let done = false;
  let unlisten: (() => void) | undefined;
  void import("@tauri-apps/api/event").then(async ({ listen }) => {
    unlisten = await listen("rune://panels-closing", () => closed());
    if (done) unlisten();
  });
  return () => {
    done = true;
    unlisten?.();
  };
}

function shut(win: Window): void {
  if (!isDesktop()) {
    win.close();
    return;
  }
  // In the app, window.close() would leave an empty frame behind.
  void import("@tauri-apps/api/core").then(({ invoke }) =>
    invoke("plugin:window|destroy", { label: "panels" }).catch(() => {}),
  );
}

/** Lets go of the window; the panels are then back in the main one. */
function release(): Window | null {
  const { win } = second.getState();
  if (!win) return null;
  if (!win.closed) {
    settle(win);
    remember(win);
  }
  stop?.();
  second.setState({ win: null, slots: null });
  return win;
}

/** The person closed the window, or brought everything back. */
export function closed(): void {
  const { workspace } = second.getState();
  const win = release();
  if (!win) return;
  save(workspace, { open: false });
  shut(win);
}

/** The project or the page is going away: the window closes and opens again with the next one. */
export function park(): void {
  const win = release();
  if (win) shut(win);
}

/** A project opened in this workspace: the window comes back as it was left. */
export function arrive(workspace: string): void {
  if (isPhone()) return;
  const { open: wasOpen, items } = savedFor(workspace);
  second.setState({ workspace, items, blocked: false });
  if (second.getState().win) {
    save(workspace, { open: true });
    if (!items.length) closed();
  } else if (wasOpen && items.length) open(workspace);
}

/** Moves a panel over or back. Opens and closes the window as needed. */
export function toggleItem(item: Item): void {
  const { items, workspace, win } = second.getState();
  const has = Boolean(win) && items.includes(item);
  const next = ITEMS.filter((i) => (i === item ? !has : items.includes(i)));
  second.setState({ items: next });
  save(workspace, { items: next });
  if (!next.length) closed();
  else if (!win) open(workspace);
  else win.focus();
}

/** After a refusal, from a press: the browser then allows it. */
export const openAgain = () => open(second.getState().workspace);
export function giveUp(): void {
  save(second.getState().workspace, { open: false });
  second.setState({ blocked: false });
}

/** Events in either window. Returns how to stop listening. */
export function listenBoth<K extends "keydown" | "pointerdown">(
  type: K,
  handler: (e: WindowEventMap[K]) => void,
  capture = false,
): () => void {
  let other: Window | null = null;
  const follow = () => {
    const next = second.getState().win;
    if (next === other) return;
    other?.removeEventListener(type, handler, capture);
    other = next;
    other?.addEventListener(type, handler, capture);
  };
  window.addEventListener(type, handler, capture);
  follow();
  const unsubscribe = second.subscribe(follow);
  return () => {
    unsubscribe();
    window.removeEventListener(type, handler, capture);
    other?.removeEventListener(type, handler, capture);
  };
}

export const listenKeys = (handler: (e: KeyboardEvent) => void, capture = false) =>
  listenBoth("keydown", handler, capture);
