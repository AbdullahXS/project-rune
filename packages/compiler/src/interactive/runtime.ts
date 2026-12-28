/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/**
 * What interactions do in a page: the one implementation, used by the preview in the Studio and,
 * as text, by exported sites (see script.ts). It reads data and compares values; nothing in a
 * document is ever run as code. Keep it free of imports: only this file is exported.
 */
import type { Action, Condition, Rule, VariableValue } from "@rune/document";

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
  go(href: string, newTab: boolean): void;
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

  // The open overlays, lowest first, each with what had the focus before it.
  const open: { dialog: HTMLDialogElement; opener: HTMLElement | null }[] = [];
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
  const show = (pageId: string, opener: HTMLElement | null) => {
    const dialog = doc.getElementById(`ov-${pageId}`) as HTMLDialogElement | null;
    if (!dialog || dialog.open) return;
    // An overlay that was swapped out was itself opened from somewhere: go back there.
    const at = opener?.getBoundingClientRect();
    dialog.showModal();
    open.push({ dialog, opener });
    if (at && (at.width > 0 || at.height > 0)) place(dialog, opener);
  };
  const close = (refocus: boolean) => {
    const top = open.pop();
    if (!top) return null;
    top.dialog.close();
    if (refocus && top.opener?.isConnected) top.opener.focus({ preventScroll: true });
    return top;
  };
  const closeAll = () => {
    while (open.length > 0) close(open.length === 1);
  };

  const go = (href: string, newTab: boolean) => {
    if (host) return host.go(href, newTab);
    if (newTab) view.open(href, "_blank", "noopener");
    else view.location.href = href;
  };

  const act = (action: Action, el: HTMLElement, touched: Set<string>) => {
    if (action.do === "open") show(action.pageId, el);
    else if (action.do === "swap") {
      const before = close(false);
      show(action.pageId, before ? before.opener : el);
    } else if (action.do === "close") close(true);
    else if (action.do === "back") host ? host.back() : view.history.back();
    else if (action.do === "go") {
      closeAll();
      go(action.href, action.newTab === true);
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
  const run = (el: HTMLElement): boolean => {
    const rules: Rule[] = JSON.parse(el.dataset.ix as string);
    const rule = rules.find((r) => !r.when || conditionHolds(r.when, state.vars));
    if (!rule) return false;
    const touched = new Set<string>();
    for (const action of rule.actions) act(action, el, touched);
    changed(touched);
    return true;
  };

  let pressed: EventTarget | null = null;
  const onDown = (e: Event) => {
    pressed = e.target;
  };
  const onClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    const top = open[open.length - 1];
    // Both ends of the click must be outside, so selecting text up to the edge closes nothing.
    if (top && target === top.dialog && (pressed === target || pressed === null)) {
      if (top.dialog.dataset.outside !== "off") close(true);
      return;
    }
    const el = target.closest?.<HTMLElement>("a[href],[data-ix]");
    if (!el?.dataset.ix || el.getAttribute("aria-disabled") === "true") return;
    // A link opened in a new tab by the visitor is just a link.
    if (el.hasAttribute("href") && (e.ctrlKey || e.metaKey || e.shiftKey)) return;
    if (run(el)) e.preventDefault();
  };
  const onKey = (e: KeyboardEvent) => {
    // Browsers close a dialog on the second Escape, whatever the page says, unless it takes the key.
    if (e.key === "Escape" && open[open.length - 1]?.dialog.dataset.escape === "off") {
      e.preventDefault();
      return;
    }
    const el = e.target as HTMLElement;
    if ((e.key !== "Enter" && e.key !== " ") || !el.dataset?.ix) return;
    if (el.tagName === "BUTTON" || el.hasAttribute("href")) return;
    e.preventDefault();
    run(el);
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
    if (gone?.opener?.isConnected) gone.opener.focus({ preventScroll: true });
  };
  /** An app that draws another page into the same document says so with this event. */
  const onPage = () => {
    open.length = 0;
    readPage();
  };

  for (const id of Object.keys(data.vars)) state.vars[id] ??= data.vars[id] as VariableValue;
  load();
  readPage();
  doc.addEventListener("pointerdown", onDown, true);
  doc.addEventListener("click", onClick);
  doc.addEventListener("keydown", onKey);
  doc.addEventListener("cancel", onCancel, true);
  doc.addEventListener("close", onClose, true);
  view.addEventListener("rune:page", onPage);
  return () => {
    doc.removeEventListener("pointerdown", onDown, true);
    doc.removeEventListener("click", onClick);
    doc.removeEventListener("keydown", onKey);
    doc.removeEventListener("cancel", onCancel, true);
    doc.removeEventListener("close", onClose, true);
    view.removeEventListener("rune:page", onPage);
  };
}
