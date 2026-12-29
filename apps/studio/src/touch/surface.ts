/**
 * Fingers on a canvas. Every canvas of Rune answers to pointer events as a mouse sends them; this
 * stands in front of it and passes on only what one finger means, once that is clear:
 * a tap is a click, a drag begins after a small dead zone, a held finger is a right click.
 * Two fingers never reach the canvas: they move and zoom the view. ADR-0038.
 */
import { isResting, isWriting, penEvent, touchState } from "./state.ts";

export interface At {
  x: number;
  y: number;
}
/** Two fingers since they began: what was under `from` is now under `at`, `k` times as large. */
export interface Pinch {
  k: number;
  from: At;
  at: At;
}
export interface Surface {
  /** In window coordinates. `move` is always told from the start, so nothing adds up. */
  view: { start?(from: At): void; move(to: Pinch): void; end?(): void };
  undo?(): void;
  redo?(): void;
  /** Left to the browser: buttons, fields, text that is being typed. */
  own?(target: Element): boolean;
  /** The tool in hand draws. After a pen was used, a finger moves the view instead. */
  draws?(): boolean;
  /** Handles too small for a finger: a drag takes the nearest within reach. */
  grips?: string;
  /** Those among them that are chosen by a tap as well, such as the points of a path. */
  points?: string;
  /** Small marks in the middle of things: a finger there means the thing under them. */
  through?: string;
}

/** A finger wobbles this far without meaning it. */
export const DEAD_ZONE = 9;
const DRAWN = 3;
const PRESS = 500;
const TWICE = 320;
const TAP = 320;
/** How far from a handle a finger still takes it: 44 px across. */
const REACH = 22;
/** A second finger this soon after a drag began was meant as two fingers from the start. */
const LATE = 180;
/** The browser's own business, unless marked as part of the canvas. */
const FIELDS =
  ":is(button, a[href], input, select, textarea, label, [contenteditable='true']):not([data-canvas])";

interface Finger {
  id: number;
  target: Element;
  down: PointerEvent;
  /** Window coordinates; followed on the screen, because a frame may be scaled meanwhile. */
  from: At;
  screen: At;
  at: At;
}
type Mode =
  | "none"
  /** One finger is down; what it means is not yet known. */
  | "wait"
  | "own"
  /** Passed on to the canvas. */
  | "drag"
  | "many"
  /** Nothing more until all fingers are up. */
  | "done";

const ours = new WeakSet<Event>();
const middle = (a: At, b: At): At => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const apart = (a: At, b: At) => Math.hypot(a.x - b.x, a.y - b.y);
/** Frames count their time from their own start. */
const when = (e: Event) =>
  e.timeStamp + ((e as UIEvent).view?.performance.timeOrigin ?? performance.timeOrigin);
const documentOf = (t: Document | Element): Document =>
  "defaultView" in t ? t : (t.ownerDocument as Document);

/** The frame a document is shown in, if any, and how much larger than itself it is drawn. */
function frameOf(doc: Document): { left: number; top: number; scale: number } {
  const frame = doc.defaultView?.frameElement as HTMLElement | null | undefined;
  if (!frame) return { left: 0, top: 0, scale: 1 };
  const r = frame.getBoundingClientRect();
  return { left: r.left, top: r.top, scale: r.width / (frame.offsetWidth || r.width || 1) };
}
const outside = (doc: Document, e: { clientX: number; clientY: number }): At => {
  const f = frameOf(doc);
  return { x: f.left + e.clientX * f.scale, y: f.top + e.clientY * f.scale };
};

/** The handle a finger means: the nearest within reach, less far inside a small selection. */
export function gripAt(root: Element, selector: string, at: At): Element | null {
  const all = [...root.querySelectorAll(selector)]
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => r.width > 0 || r.height > 0);
  if (all.length === 0) return null;
  const x0 = Math.min(...all.map(({ r }) => r.left + r.width / 2));
  const x1 = Math.max(...all.map(({ r }) => r.left + r.width / 2));
  const y0 = Math.min(...all.map(({ r }) => r.top + r.height / 2));
  const y1 = Math.max(...all.map(({ r }) => r.top + r.height / 2));
  /** Between the outermost ones; those of a bar lie on one line. */
  const between = (n: number, from: number, to: number) =>
    to - from < 1 ? Math.abs(n - from) < REACH : n > from && n < to;
  const within = all.length > 1 && between(at.x, x0, x1) && between(at.y, y0, y1);
  // Something small has to be movable too, not only resizable.
  const room = Math.min(...[x1 - x0, y1 - y0].filter((n) => n >= 1));
  const reach = within ? Math.min(REACH, room / 4) : REACH;
  let best: { el: Element; far: number; size: number } | null = null;
  for (const { el, r } of all) {
    const far = Math.hypot(
      Math.max(r.left - at.x, 0, at.x - r.right),
      Math.max(r.top - at.y, 0, at.y - r.bottom),
    );
    if (far > reach) continue;
    // A corner is a point and an edge a line: near both, the corner is meant.
    const size = Math.max(r.width, r.height);
    const bias = size > 2 * REACH ? REACH / 2 : 0;
    if (!best || far + bias < best.far || (far + bias === best.far && size < best.size)) {
      best = { el, far: far + bias, size };
    }
  }
  return best?.el ?? null;
}

/** One canvas; its frames are attached one by one. Returns what takes a document or element away. */
export function touchSurface(options: () => Surface) {
  const fingers = new Map<number, Finger>();
  let mode: Mode = "none";
  let grip: Element | null = null;
  /** Events are given on by hand: the handle is in another document than the finger. */
  let relay: Element | null = null;
  let began = 0;
  let most = 0;
  let moved = false;
  let timer = 0;
  let pinch: { from: At; wide: number } | null = null;
  let tapped: { time: number; at: At } | null = null;
  let menuUntil = 0;
  let pairUntil = 0;
  let written: At | null = null;
  let gripRoot: Element | null = null;

  const reset = () => {
    clearTimeout(timer);
    fingers.clear();
    mode = "none";
    grip = relay = null;
    pinch = null;
    most = 0;
    moved = false;
  };
  const endView = () => {
    if (pinch) options().view.end?.();
    pinch = null;
  };

  /** The same event again, for the canvas; `like` says where and how hard. */
  const send = (
    type: string,
    f: Finger,
    like: PointerEvent,
    more: PointerEventInit & { detail?: number } = {},
    target = grip ?? f.target,
  ): Event => {
    const doc = target.ownerDocument;
    const win = doc.defaultView ?? window;
    const other = doc !== f.target.ownerDocument;
    const place = other ? outside(f.target.ownerDocument, like) : null;
    const up = type === "pointerup" || type === "pointercancel";
    const init: PointerEventInit = {
      bubbles: true,
      cancelable: type !== "pointercancel",
      composed: true,
      view: win,
      clientX: place?.x ?? like.clientX,
      clientY: place?.y ?? like.clientY,
      screenX: like.screenX,
      screenY: like.screenY,
      pointerId: f.id,
      pointerType: "touch",
      isPrimary: true,
      width: like.width,
      height: like.height,
      pressure: up ? 0 : like.pressure || 0.5,
      button: type === "pointermove" ? -1 : 0,
      buttons: up ? 0 : 1,
      shiftKey: like.shiftKey || touchState.getState().adding,
      ctrlKey: like.ctrlKey,
      altKey: like.altKey,
      metaKey: like.metaKey,
      ...more,
    };
    const Kind =
      type.startsWith("pointer") || type === "contextmenu" ? "PointerEvent" : "MouseEvent";
    const event: Event = new (win as unknown as typeof globalThis)[Kind](type, init);
    ours.add(event);
    // Handles are taken off the screen while one of them is dragged; what follows goes on from there.
    (target.isConnected ? target : (gripRoot ?? target)).dispatchEvent(event);
    return event;
  };

  const press = (f: Finger, detail = 1) => {
    relay = grip && grip.ownerDocument !== f.target.ownerDocument ? grip : null;
    send("pointerdown", f, f.down, { detail });
  };

  const held = (f: Finger) => {
    if (mode !== "wait") return;
    // With a pen about, a finger that stays is the hand.
    if (options().draws?.() && touchState.getState().pen) return;
    const right = { button: 2, buttons: 0, shiftKey: false };
    const event = send("contextmenu", f, f.down, right, f.target);
    if (!event.defaultPrevented) return;
    mode = "done";
    navigator.vibrate?.(8);
  };

  const tap = (f: Finger, e: PointerEvent) => {
    const twice = isSecond(e, f.at);
    if (!grip?.matches(options().points || ":not(*)")) grip = null;
    const detail = twice ? 2 : 1;
    press(f, detail);
    send("pointerup", f, e, { detail });
    send("click", f, e, { detail });
    if (twice) send("dblclick", f, e, { detail: 2 });
  };

  const isSecond = (e: PointerEvent, at: At): boolean => {
    const twice = tapped !== null && when(e) - tapped.time < TWICE && apart(tapped.at, at) < 28;
    tapped = twice ? null : { time: when(e), at };
    return twice;
  };
  /** A pen goes straight to the canvas. Only its double tap is told here: not every browser does. */
  const pen = (e: PointerEvent) => {
    const at = outside((e.target as Element).ownerDocument, e);
    if (e.type === "pointerdown") written = at;
    if (e.type !== "pointerup" || !written || apart(written, at) > DEAD_ZONE / 2) return;
    if (!isSecond(e, at)) return;
    pairUntil = when(e) + 400;
    send(
      "dblclick",
      { id: e.pointerId, target: e.target as Element, down: e, from: at, screen: at, at },
      e,
      { detail: 2 },
      e.target as Element,
    );
  };

  const track = (e: PointerEvent, target: Element): Finger => {
    const at = outside(target.ownerDocument, e);
    const f = {
      id: e.pointerId,
      target,
      down: e,
      from: at,
      screen: { x: e.screenX, y: e.screenY },
      at,
    };
    fingers.set(e.pointerId, f);
    return f;
  };
  const follow = (f: Finger, e: PointerEvent) => {
    f.at = { x: f.from.x + e.screenX - f.screen.x, y: f.from.y + e.screenY - f.screen.y };
  };

  const many = () => {
    const [a, b] = [...fingers.values()];
    if (!a || !b) return;
    const centre = middle(a.at, b.at);
    const wide = Math.max(1, apart(a.at, b.at));
    if (!pinch) {
      const from = middle(a.from, b.from);
      const slack = Math.abs(wide - apart(a.from, b.from));
      if (apart(centre, from) < DEAD_ZONE / 2 && slack < DEAD_ZONE) return;
      moved = true;
      // Three fingers are for redo; they move nothing.
      if (most > 2) return;
      // From here on, so that the view does not jump by the dead zone.
      pinch = { from: centre, wide };
      options().view.start?.(centre);
      return;
    }
    options().view.move({ k: wide / pinch.wide, from: pinch.from, at: centre });
  };
  const alone = (f: Finger) => {
    if (!pinch) {
      pinch = { from: f.at, wide: 1 };
      options().view.start?.(f.at);
    }
    options().view.move({ k: 1, from: pinch.from, at: f.at });
  };

  const down = (e: PointerEvent, hit: Element): boolean => {
    let target = hit;
    if (fingers.size === 0) reset();
    if (isResting(e)) {
      // Known, so that its lifting is not taken for a tap.
      track(e, target);
      if (mode === "none") mode = "done";
      return true;
    }
    const surface = options();
    const first = fingers.size === 0;
    const { through } = surface;
    if (through && target.closest(through)) {
      const stack = target.ownerDocument.elementsFromPoint(e.clientX, e.clientY);
      target = stack.find((el) => !el.closest(through)) ?? target;
    }
    if (first && (surface.own?.(target) ?? false)) {
      track(e, target);
      mode = "own";
      began = when(e);
      return false;
    }
    if (mode === "done") {
      track(e, target);
      return true;
    }
    if (mode === "drag") {
      // While something is dragged, another finger is an accident, unless both were meant.
      if (when(e) - began > LATE) return true;
      const only = [...fingers.values()][0];
      if (only) send("pointercancel", only, e);
    }
    const f = track(e, target);
    most = Math.max(most, fingers.size);
    if (first) {
      began = when(e);
      mode = "wait";
      const { grips } = surface;
      grip = grips && gripRoot ? gripAt(gripRoot, grips, f.at) : null;
      clearTimeout(timer);
      timer = window.setTimeout(() => held(f), PRESS);
      return true;
    }
    clearTimeout(timer);
    mode = "many";
    grip = relay = null;
    return true;
  };

  const move = (e: PointerEvent): boolean => {
    const f = fingers.get(e.pointerId);
    if (!f) return mode === "drag";
    follow(f, e);
    if (mode === "own") return false;
    if (mode === "drag") {
      if (relay) send("pointermove", f, e);
      return relay !== null;
    }
    if (mode === "many") {
      if (pinch && fingers.size < 2) return true;
      many();
      return true;
    }
    if (mode !== "wait") return true;
    const { draws } = options();
    const drawing = draws?.() ?? false;
    if (apart(f.at, f.from) < (drawing ? DRAWN : DEAD_ZONE)) return true;
    clearTimeout(timer);
    if (drawing && touchState.getState().pen) {
      alone(f);
      return true;
    }
    mode = "drag";
    began = when(e);
    press(f);
    if (relay) send("pointermove", f, e);
    return relay !== null;
  };

  const up = (e: PointerEvent): boolean => {
    const f = fingers.get(e.pointerId);
    // Never ours: a finger that came late to a drag.
    if (!f) return mode === "drag" || mode === "done" || mode === "many";
    const lost = e.type === "pointercancel";
    const was = mode;
    let swallow = true;
    if (was === "own") swallow = false;
    else if (was === "drag") {
      if (relay) send(e.type, f, e);
      swallow = relay !== null;
    } else if (was === "wait") {
      clearTimeout(timer);
      if (pinch) endView();
      else if (!lost) {
        follow(f, e);
        tap(f, e);
      }
    } else if (was === "many") {
      if (lost) moved = true;
      if (pinch) {
        endView();
        mode = "done";
      }
    }
    fingers.delete(e.pointerId);
    if (fingers.size > 0) return swallow;
    const quick = was === "many" && !moved && when(e) - began < TAP + 80 * most;
    const count = most;
    reset();
    if (quick && count === 2) options().undo?.();
    if (quick && count === 3) options().redo?.();
    return swallow;
  };

  /** `grips` are looked for in the element given first, also for fingers inside its frames. */
  const attach = (root: Document | HTMLElement): (() => void) => {
    const doc = documentOf(root);
    const win = doc.defaultView;
    if (!win) return () => {};
    if (root !== doc) gripRoot = root as Element;
    const inside = (target: EventTarget | null): target is Element =>
      target !== null && "ownerDocument" in target && root.contains(target as Node);

    const onPointer = (event: Event) => {
      const e = event as PointerEvent;
      if (ours.has(e)) return;
      if (e.pointerType === "pen") {
        penEvent(e);
        if (e.type === "pointerdown" && fingers.size > 0) {
          // The hand was there first: what it began is taken back.
          const only = [...fingers.values()][0];
          clearTimeout(timer);
          if (mode === "drag" && only) send("pointercancel", only, e);
          endView();
          if (mode !== "own") mode = "done";
        }
        if (inside(e.target) && (e.type === "pointerdown" || e.type === "pointerup")) {
          // After the canvas has had the event itself.
          setTimeout(() => pen(e));
        }
        return;
      }
      if (e.pointerType !== "touch") return;
      let swallow = false;
      if (e.type === "pointerdown") {
        if (!inside(e.target)) return;
        // Fields and buttons on a canvas; those in a page are part of the design.
        const field = root !== doc && e.target.closest(FIELDS);
        if (field && fingers.size === 0) return;
        swallow = down(e, e.target);
      } else if (fingers.has(e.pointerId) || inside(e.target)) {
        if (fingers.size === 0) return;
        swallow = e.type === "pointermove" ? move(e) : up(e);
      }
      if (swallow) e.stopImmediatePropagation();
    };
    /** No scrolling, zooming or made-up mouse events by the browser. */
    const onTouch = (event: Event) => {
      const e = event as TouchEvent;
      if (!inside(e.target)) return;
      if (root !== doc && (e.target as Element).closest(FIELDS) && e.touches.length < 2) return;
      if (mode === "own" && e.touches.length < 2) return;
      // The canvas is kept still by `touch-action`; a pen keeps its clicks.
      if (isWriting()) return;
      if (e.cancelable) e.preventDefault();
    };
    /** Some systems open a menu for a held finger by themselves; it has been dealt with here. */
    const onMenu = (e: Event) => {
      if (ours.has(e)) {
        menuUntil = when(e) + 1200;
        return;
      }
      const touch = (e as PointerEvent).pointerType === "touch" || fingers.size > 0;
      if (!inside(e.target) || mode === "own" || !(touch || when(e) < menuUntil)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onPair = (e: Event) => {
      if (!ours.has(e) && inside(e.target) && when(e) < pairUntil) e.stopImmediatePropagation();
    };
    const pointer = ["pointerdown", "pointermove", "pointerup", "pointercancel"];
    for (const type of pointer) win.addEventListener(type, onPointer, true);
    const active = { capture: true, passive: false };
    for (const type of ["touchstart", "touchmove"]) win.addEventListener(type, onTouch, active);
    win.addEventListener("contextmenu", onMenu, true);
    win.addEventListener("dblclick", onPair, true);
    return () => {
      for (const type of pointer) win.removeEventListener(type, onPointer, true);
      for (const type of ["touchstart", "touchmove"]) win.removeEventListener(type, onTouch, true);
      win.removeEventListener("contextmenu", onMenu, true);
      win.removeEventListener("dblclick", onPair, true);
      if ([...fingers.values()].some((f) => f.target.ownerDocument === doc)) {
        endView();
        reset();
      }
    };
  };
  return { attach };
}
