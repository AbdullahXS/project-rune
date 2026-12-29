/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/**
 * What interactions do in a page: the one implementation, used by the preview in the Studio and,
 * as text, by exported sites (see script.ts). It reads data and compares values; nothing in a
 * document is ever run as code. Keep it free of imports: only this file is exported.
 */
import type { Action, Condition, Rule, ScreenTransition, VariableValue } from "@rune/document";

export type Vars = Record<string, VariableValue>;

export interface InteractionState {
  vars: Vars;
  /** Chosen modes by group. */
  modes: Record<string, string>;
}

export interface InteractionData {
  /** Names the stored state, so that two sites on one address do not mix. */
  key: string;
  vars: Vars;
  /** The modes that a click can choose, by group. */
  modes: Record<string, string[]>;
}

/** What the preview does itself. A published page follows its own links and remembers its state. */
export interface InteractionHost {
  state: InteractionState;
  go(href: string, newTab: boolean, transition?: ScreenTransition): void;
  back(): void;
}

export function conditionHolds(condition: Condition, vars: Readonly<Vars>): boolean {
  const test = (t: Condition["tests"][number]): boolean => {
    const value = vars[t.variable];
    if (value === undefined) return false;
    if (t.is === "is") return value === t.value;
    if (t.is === "is-not") return value !== t.value;
    if (t.is === "above") return value > t.value;
    if (t.is === "below") return value < t.value;
    return String(value).toLowerCase().includes(String(t.value).toLowerCase());
  };
  return condition.match === "any" ? condition.tests.some(test) : condition.tests.every(test);
}

/**
 * How the next screen comes in and the last one leaves. Back plays the same move the other way
 * round; `lastOnTop` says that the one that leaves lies over the other then.
 */
export function screenMove(move: ScreenTransition, back = false) {
  const places = { right: "100% 0", left: "-100% 0", top: "0 -100%", bottom: "0 100%" };
  const across = { right: "left", left: "right", top: "bottom", bottom: "top" } as const;
  const side = move.from && places[move.from] ? move.from : "right";
  const from = (place: string): Keyframe[] => [{ translate: place }, { translate: "0 0" }];
  const to = (place: string): Keyframe[] => [{ translate: "0 0" }, { translate: place }];
  const still: Keyframe[] = [{ opacity: 1 }, { opacity: 1 }];
  const curve = move.easing || "ease-out";
  const mirrored = { "ease-in": "ease-out", "ease-out": "ease-in" } as Record<string, string>;
  const timing: KeyframeAnimationOptions = {
    duration: Number(move.duration) || 0,
    easing: back ? mirrored[curve] || curve : curve,
    fill: "both",
  };
  if (move.kind === "push") {
    const comes = back ? across[side] : side;
    return { next: from(places[comes]), last: to(places[across[comes]]), timing, lastOnTop: false };
  }
  if (move.kind === "slide") {
    return back
      ? { next: still, last: to(places[side]), timing, lastOnTop: true }
      : { next: from(places[side]), last: still, timing, lastOnTop: false };
  }
  return { next: [{ opacity: 0 }, { opacity: 1 }], last: still, timing, lastOnTop: false };
}

/**
 * Calls `done` once: when the movements have ended or were taken back, and at the latest a moment
 * after they should have. A movement that is held up, as in a hidden tab, reports no end at all.
 */
export function afterMoves(moves: Animation[], duration: number, done: () => void): void {
  let over = false;
  const end = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    done();
  };
  const timer = setTimeout(end, duration + 250);
  Promise.allSettled(moves.map((move) => move.finished)).then(end);
}

export function startInteractions(
  doc: Document,
  data: InteractionData,
  host?: InteractionHost,
): () => void {
  const view = doc.defaultView as Window;
  const state: InteractionState = host ? host.state : { vars: {}, modes: {} };

  const load = () => {
    if (host) return;
    try {
      const saved = JSON.parse(view.sessionStorage.getItem(data.key) || "{}");
      for (const id of Object.keys(data.vars)) {
        const value = saved.vars?.[id];
        if (typeof value === typeof data.vars[id]) state.vars[id] = value;
      }
      for (const id of Object.keys(data.modes)) {
        if (data.modes[id]?.includes(saved.modes?.[id])) state.modes[id] = saved.modes[id];
      }
    } catch {
      // Storage can be switched off; the page then starts afresh.
    }
  };
  const save = () => {
    if (host) return;
    try {
      view.sessionStorage.setItem(data.key, JSON.stringify(state));
    } catch {
      // As above.
    }
  };

  const calm = () => view.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

  // ── from page to page of a published site ──
  // The page that is left notes how the next one comes, and that one carries it out. A browser
  // that cannot show both pages at once changes them without a transition.
  interface Move {
    move: ScreenTransition;
    back: boolean;
    /** The address it is meant for. Unknown when going back. */
    to?: string;
  }
  const noted = <T>(name: string): T | null => {
    try {
      return JSON.parse(view.sessionStorage.getItem(`${data.key}:${name}`) || "null");
    } catch {
      return null;
    }
  };
  const note = (name: string, value: unknown) => {
    try {
      view.sessionStorage.setItem(`${data.key}:${name}`, JSON.stringify(value));
    } catch {
      // Without storage there is no transition.
    }
  };
  const address = (href = view.location.href) =>
    new URL(href, view.location.href).href.split("#")[0] as string;
  let leaving = false;
  const leave = (next: Move) => {
    leaving = true;
    note("move", next);
  };
  /** Moves the pictures the browser took of both pages, and takes them away afterwards. */
  const movePages = (transition: ViewTransition, { move, back }: Move) => {
    const { next, last, timing, lastOnTop } = screenMove(move, back);
    const root = doc.documentElement;
    const over = last.map((frame) => ({ ...frame, zIndex: lastOnTop ? 1 : 0 }));
    const moves = [
      root.animate(next, { ...timing, pseudoElement: "::view-transition-new(root)" }),
      root.animate(over, { ...timing, pseudoElement: "::view-transition-old(root)" }),
    ];
    // The page lies under these pictures and cannot be used until they are gone.
    afterMoves(moves, Number(timing.duration), () => {
      transition.skipTransition();
      // They keep their last state (`fill`), which the pictures of a later transition would take on.
      for (const played of moves) played.cancel();
    });
  };
  const onSwap = (e: Event) => {
    if (!leaving) (e as PageSwapEvent).viewTransition?.skipTransition();
    leaving = false;
  };
  const onReveal = (e: Event) => {
    const move = noted<Move>("move");
    note("move", null);
    const ours = move?.move && (!move.to || move.to === address()) ? move : null;
    const came = noted<Record<string, ScreenTransition>>("came") || {};
    if (ours && !ours.back) note("came", { ...came, [address()]: ours.move });
    const transition = (e as PageRevealEvent).viewTransition;
    if (!transition) return;
    if (!ours || calm()) return transition.skipTransition();
    transition.ready.then(() => movePages(transition, ours)).catch(() => {});
  };
  /** Pages that an app draws into the same document, and that it announces with `rune:page`. */
  const within = (move: ScreenTransition, href: string) => {
    const drawn = new Promise<void>((done) => {
      view.addEventListener("rune:page", () => done(), { once: true });
      view.setTimeout(done, 500);
    });
    const change = doc.startViewTransition(() => {
      view.location.href = href;
      return drawn;
    });
    change.ready.then(() => movePages(change, { move, back: false })).catch(() => {});
  };

  // What to redo when a variable changes, by variable: a page may have thousands of elements.
  let uses: Record<string, (() => void)[]> = {};
  const showModes = () => {
    const modes = Object.keys(state.modes).map((id) => `${id}:${state.modes[id]}`);
    if (modes.length > 0) doc.documentElement.setAttribute("data-modes", modes.join(" "));
    else doc.documentElement.removeAttribute("data-modes");
  };
  const changed = (ids: Iterable<string>) => {
    const due = new Set<() => void>();
    for (const id of ids) for (const update of uses[id] ?? []) due.add(update);
    for (const update of due) update();
  };
  const readPage = () => {
    uses = {};
    const add = (ids: string[], update: () => void) => {
      for (const id of new Set(ids)) {
        uses[id] ??= [];
        (uses[id] as (() => void)[]).push(update);
      }
      update();
    };
    for (const el of doc.querySelectorAll<HTMLElement>("[data-show]")) {
      const when: Condition = JSON.parse(el.dataset.show as string);
      add(
        when.tests.map((t) => t.variable),
        () => {
          el.hidden = !conditionHolds(when, state.vars);
        },
      );
    }
    for (const el of doc.querySelectorAll<HTMLElement>("[data-text]")) {
      const id = el.dataset.text as string;
      add([id], () => {
        const text = String(state.vars[id] ?? "");
        if (el.textContent !== text) el.textContent = text;
      });
    }
    showModes();
  };

  // Rules that carry themselves out after a while, of the page and of each overlay that is open.
  let waiting: { timer: ReturnType<typeof setTimeout>; dialog: Element | null }[] = [];
  const wait = (dialog: Element | null) => {
    for (const el of (dialog || doc).querySelectorAll<HTMLElement>("[data-delay]")) {
      if (el.closest("dialog") !== dialog) continue;
      const { after, rules } = JSON.parse(el.dataset.delay as string);
      // Not the page's own timer: the preview shows pages where scripts are off, and there it rests.
      const timer = setTimeout(() => {
        // Nothing comes from an element that is not shown.
        if (el.isConnected && !el.closest("[data-show][hidden]")) run(el, rules);
      }, after);
      waiting.push({ timer, dialog });
    }
  };
  const stopWaiting = (dialog?: Element) => {
    waiting = waiting.filter((w) => {
      if (dialog && w.dialog !== dialog) return true;
      clearTimeout(w.timer);
      return false;
    });
  };

  // The open overlays, lowest first, each with what had the focus before it.
  interface Open {
    dialog: HTMLDialogElement;
    opener: HTMLElement | null;
    /** Plays its way out, then calls `done`. Absent: it is gone at once. */
    out?: (done: () => void) => void;
  }
  const open: Open[] = [];
  /** Brings an overlay in, from beyond the edge of the window, and tells how it leaves again. */
  const moveIn = (dialog: HTMLDialogElement, move: ScreenTransition) => {
    const panel = dialog.firstElementChild as HTMLElement;
    const box = panel.getBoundingClientRect();
    const far = {
      right: `${dialog.clientWidth - box.left}px 0`,
      left: `${-box.right}px 0`,
      top: `0 ${-box.bottom}px`,
      bottom: `0 ${dialog.clientHeight - box.top}px`,
    };
    const { timing } = screenMove(move);
    const play = (reverse: boolean) => {
      const both: KeyframeAnimationOptions = {
        ...timing,
        direction: reverse ? "reverse" : "normal",
        // Afterwards its own place counts again, as when the window changes its size.
        fill: reverse ? "both" : "none",
      };
      if (move.kind === "dissolve") return dialog.animate([{ opacity: 0 }, { opacity: 1 }], both);
      dialog.animate([{ offset: 0, backgroundColor: "transparent" }], both);
      const place = (move.from && far[move.from]) || far.right;
      return panel.animate([{ translate: place }, { translate: "0 0" }], both);
    };
    dialog.style.animation = "none";
    play(false);
    return (done: () => void) => afterMoves([play(true)], Number(timing.duration), done);
  };
  const place = (dialog: HTMLDialogElement, opener: HTMLElement | null) => {
    const panel = dialog.firstElementChild as HTMLElement | null;
    if (!panel || dialog.dataset.at !== "trigger" || !opener) return;
    const from = opener.getBoundingClientRect();
    const gap = Number(dialog.dataset.offset) || 0;
    const width = dialog.clientWidth;
    const height = dialog.clientHeight;
    const size = panel.getBoundingClientRect();
    const below = from.bottom + gap;
    const above = from.top - gap - size.height;
    const top = below + size.height > height && above >= 0 ? above : below;
    panel.style.position = "absolute";
    panel.style.left = `${Math.max(0, Math.min(from.left, width - size.width))}px`;
    panel.style.top = `${Math.max(0, Math.min(top, height - size.height))}px`;
  };
  const show = (pageId: string, opener: HTMLElement | null, move?: ScreenTransition) => {
    const dialog = doc.getElementById(`ov-${pageId}`) as HTMLDialogElement | null;
    if (!dialog || dialog.open) return;
    // An overlay that was swapped out was itself opened from somewhere: go back there.
    const at = opener?.getBoundingClientRect();
    dialog.showModal();
    const entry: Open = { dialog, opener };
    open.push(entry);
    if (at && (at.width > 0 || at.height > 0)) place(dialog, opener);
    dialog.style.animation = "";
    if (move && !calm()) entry.out = moveIn(dialog, move);
    wait(dialog);
  };
  /** `slowly`: nothing comes after it, so it may take its time. */
  const close = (refocus: boolean, slowly = refocus) => {
    const top = open.pop();
    if (!top) return null;
    const { dialog, opener, out } = top;
    stopWaiting(dialog);
    const finish = () => {
      dialog.close();
      for (const move of dialog.getAnimations?.({ subtree: true }) ?? []) move.cancel();
      if (refocus && opener?.isConnected) opener.focus({ preventScroll: true });
    };
    if (slowly && out && !calm()) out(finish);
    else finish();
    return top;
  };
  const closeAll = () => {
    while (open.length > 0) close(open.length === 1, false);
  };

  const go = (href: string, newTab: boolean, move?: ScreenTransition) => {
    if (host) return host.go(href, newTab, move);
    if (newTab) {
      view.open(href, "_blank", "noopener");
      return;
    }
    if (move && !calm()) {
      if (href.startsWith("#/") && href !== view.location.hash && "startViewTransition" in doc) {
        return within(move, href);
      }
      if (!href.startsWith("#")) leave({ move, back: false, to: address(href) });
    }
    view.location.href = href;
  };
  const back = () => {
    if (host) return host.back();
    const move = noted<Record<string, ScreenTransition>>("came")?.[address()];
    if (move && !calm()) leave({ move, back: true });
    view.history.back();
  };

  const act = (action: Action, el: HTMLElement, touched: Set<string>) => {
    if (action.do === "open") show(action.pageId, el, action.transition);
    else if (action.do === "swap") {
      const before = close(false);
      show(action.pageId, before ? before.opener : el);
    } else if (action.do === "close") close(true);
    else if (action.do === "back") back();
    else if (action.do === "go") {
      closeAll();
      go(action.href, action.newTab === true, action.transition);
    } else {
      if (action.do === "set") state.vars[action.variable] = action.value;
      else if (action.do === "add") {
        const sum = Number(state.vars[action.variable]) + action.by;
        // Without this, 0.1 + 0.2 would show as 0.30000000000000004.
        state.vars[action.variable] = Math.round(sum * 1e6) / 1e6;
      } else if (action.do === "toggle") {
        state.vars[action.variable] = !state.vars[action.variable];
      } else {
        state.modes[action.groupId] = action.modeId;
        showModes();
      }
      if (action.do !== "mode") touched.add(action.variable);
      // At once, since a later action of the same click may leave the page.
      save();
    }
  };

  /** False when no rule applies, so that a link still leads where it says. */
  const run = (el: HTMLElement, rules: Rule[]): boolean => {
    const rule = rules.find((r) => !r.when || conditionHolds(r.when, state.vars));
    if (!rule) return false;
    const touched = new Set<string>();
    for (const action of rule.actions) act(action, el, touched);
    changed(touched);
    return true;
  };

  let pressed: EventTarget | null = null;
  let finger = false;
  const onDown = (e: PointerEvent) => {
    pressed = e.target;
    finger = e.pointerType === "touch";
  };

  // A page that appears under a resting pointer is not hovered until that moves.
  let resting: { x: number; y: number } | null = null;
  let moved = false;
  const enter = (target: EventTarget | null, from: Element | null) => {
    // Nor is what lies under an overlay that has just closed.
    const shut = from?.closest?.("dialog");
    let el = (target as Element | null)?.closest?.<HTMLElement>("[data-hover]");
    while (el && !el.contains(from)) {
      if (el.getAttribute("aria-disabled") !== "true" && !(shut && !shut.contains(el))) {
        run(el, JSON.parse(el.dataset.hover as string));
      }
      el = el.parentElement?.closest<HTMLElement>("[data-hover]");
    }
  };
  const onOver = (e: PointerEvent) => {
    if (moved && e.pointerType !== "touch") enter(e.target, e.relatedTarget as Element | null);
  };
  const onMove = (e: PointerEvent) => {
    if (moved || e.pointerType === "touch") return;
    if (!resting) resting = { x: e.clientX, y: e.clientY };
    else if (resting.x !== e.clientX || resting.y !== e.clientY) {
      moved = true;
      enter(e.target, null);
    }
  };
  /** What a click does. A finger and a key cannot hover, so for them a click does that too. */
  const clicked = (el: HTMLElement, hovers: boolean): boolean => {
    const { ix, hover } = el.dataset;
    const rules = ix || (hovers && !el.hasAttribute("href") && hover);
    return rules ? run(el, JSON.parse(rules)) : false;
  };
  const onClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    const top = open[open.length - 1];
    // Both ends of the click must be outside, so selecting text up to the edge closes nothing.
    if (top && target === top.dialog && (pressed === target || pressed === null)) {
      if (top.dialog.dataset.outside !== "off") close(true);
      return;
    }
    const hovers = finger || e.detail === 0;
    const el = target.closest?.<HTMLElement>(`a[href],[data-ix]${hovers ? ",[data-hover]" : ""}`);
    if (!el || el.getAttribute("aria-disabled") === "true") return;
    // A link opened in a new tab by the visitor is just a link.
    if (el.hasAttribute("href") && (e.ctrlKey || e.metaKey || e.shiftKey)) return;
    if (clicked(el, hovers)) e.preventDefault();
  };
  const onKey = (e: KeyboardEvent) => {
    // Browsers close a dialog on the second Escape, whatever the page says, unless it takes the key.
    if (e.key === "Escape" && open[open.length - 1]?.dialog.dataset.escape === "off") {
      e.preventDefault();
      return;
    }
    const el = e.target as HTMLElement;
    if ((e.key !== "Enter" && e.key !== " ") || !(el.dataset?.ix || el.dataset?.hover)) return;
    if (el.tagName === "BUTTON" || el.hasAttribute("href")) return;
    e.preventDefault();
    clicked(el, true);
  };
  const onCancel = (e: Event) => {
    const dialog = e.target as HTMLElement;
    if (!open.some((o) => o.dialog === dialog)) return;
    e.preventDefault();
    if (dialog.dataset.escape !== "off") close(true);
  };
  /** Browsers may still close a dialog on their own. */
  const onClose = (e: Event) => {
    const at = open.findIndex((o) => o.dialog === e.target && !o.dialog.open);
    if (at < 0) return;
    const [gone] = open.splice(at, 1);
    if (gone) stopWaiting(gone.dialog);
    if (gone?.opener?.isConnected) gone.opener.focus({ preventScroll: true });
  };
  /** An app that draws another page into the same document says so with this event. */
  const onPage = () => {
    open.length = 0;
    stopWaiting();
    readPage();
    wait(null);
  };
  /** Back on a page that the browser had put aside: what was chosen since counts here too. */
  const onShow = (e: PageTransitionEvent) => {
    if (!e.persisted) return;
    load();
    onPage();
  };

  for (const id of Object.keys(data.vars)) state.vars[id] ??= data.vars[id] as VariableValue;
  load();
  const begin = () => {
    readPage();
    wait(null);
  };
  // In the head of a page, so that a transition is ready before the page is first drawn.
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", begin, { once: true });
  else begin();
  if (!host) {
    view.addEventListener("pageswap", onSwap);
    view.addEventListener("pagereveal", onReveal);
    view.addEventListener("pageshow", onShow);
  }
  doc.addEventListener("pointerover", onOver);
  doc.addEventListener("pointermove", onMove);
  doc.addEventListener("pointerdown", onDown, true);
  doc.addEventListener("click", onClick);
  doc.addEventListener("keydown", onKey);
  doc.addEventListener("cancel", onCancel, true);
  doc.addEventListener("close", onClose, true);
  view.addEventListener("rune:page", onPage);
  return () => {
    stopWaiting();
    doc.removeEventListener("DOMContentLoaded", begin);
    view.removeEventListener("pageswap", onSwap);
    view.removeEventListener("pagereveal", onReveal);
    view.removeEventListener("pageshow", onShow);
    doc.removeEventListener("pointerover", onOver);
    doc.removeEventListener("pointermove", onMove);
    doc.removeEventListener("pointerdown", onDown, true);
    doc.removeEventListener("click", onClick);
    doc.removeEventListener("keydown", onKey);
    doc.removeEventListener("cancel", onCancel, true);
    doc.removeEventListener("close", onClose, true);
    view.removeEventListener("rune:page", onPage);
  };
}
