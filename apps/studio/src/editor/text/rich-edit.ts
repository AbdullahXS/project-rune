/**
 * Editing formatted text in place. The words and their ranges are the truth; the element on the
 * canvas is redrawn from them after every change, so what is typed looks exactly like the result.
 * The page runs no scripts: all listeners live here, in the editor.
 */
import { type Inherited, type RenderElement, resolveDirection } from "@rune/compiler";
import {
  formatRange,
  joinSegments,
  MAX_TEXT,
  normalizeRuns,
  type RuneNode,
  spliceText,
  TEXT_FORMAT_KEYS,
  type TextFormat,
  type TextFormatPatch,
  type TextRun,
  type TextSegment,
  textSegments,
} from "@rune/document";
import { listenBoth, second } from "../../second-window/window.ts";
import { linkAround, type RangeLook, rangeLook } from "./look.ts";
import { cleanText, pastedSegments, RUNE_TEXT } from "./paste.ts";
import { richMarkup } from "./rich-view.tsx";

export type TextNode = Extract<RuneNode, { type: "text" | "heading" }>;
export interface RichValue {
  text: string;
  runs: TextRun[];
}
/** One undo step of the document. */
export interface TextStep {
  value: RichValue;
  label: string;
}

interface State {
  value: RichValue;
  range: [number, number];
  label: string;
  /** Typing in one go is taken back in one go. */
  group?: string;
  at: number;
  /** A change of the whole element, already part of the document. */
  outside?: { undo(): void; redo(): void };
}

export interface RichEditOptions {
  el: HTMLElement;
  node: TextNode;
  /** The writing direction the elements around it hand down. */
  around?: Inherited;
  /** Called once with the steps to store; none when the edit was cancelled or changed nothing. */
  onCommit(steps: TextStep[]): void;
  /** Marks words that the browser does not know, in the language of the frame. */
  spelling?: boolean;
  onEnd(): void;
  /** Selection, words or formatting changed. */
  onChange?(): void;
  /** Ctrl+K. */
  onLink?(): void;
  /** Keyboard toggles with a caret in a heading and so on: false when nothing was handled. */
  onToggle?(kind: ToggleKind): void;
}

export type ToggleKind = "bold" | "italic" | "underline" | "strike";

const MAX: Record<TextNode["type"], number> = { text: MAX_TEXT, heading: 500 };
const TYPING_PAUSE = 1200;
const TAGS = /<\/?[a-z][^<>]*>/gi;

/** Parts of the editor that work on the text being edited, and may take the keyboard for it. */
const TOOLS =
  "[data-text-tools], .quick-bar, .react-aria-Popover, .ct-popover, .menu, [data-testid='underlay'], [role='dialog'], [role='menu'], [role='listbox']";
export const isTextTool = (target: EventTarget | null): boolean =>
  Boolean((target as Element | null)?.closest?.(TOOLS));

const linesOf = (el: Element): Element[] => {
  const lines = [...el.children].filter((c) => c.matches(".rl, .rli"));
  return lines.length > 0 ? lines : [el];
};

/** Offset in the plain text of a place in the drawn text. */
export function offsetAt(el: HTMLElement, container: Node, offset: number): number {
  const lines = linesOf(el);
  const range = el.ownerDocument.createRange();
  let total = 0;
  for (const [i, line] of lines.entries()) {
    if (i > 0) total += 1;
    if (line.contains(container)) {
      range.setStart(line, 0);
      range.setEnd(container, offset);
      return total + range.toString().length;
    }
    // A place between lines, given as a child number of the whole element.
    if (container === el && el.childNodes[offset] === line) return total;
    total += line.textContent?.length ?? 0;
  }
  return total;
}

/** The place of an offset. It belongs to the letter before it, whose look typing continues. */
export function placeAt(el: HTMLElement, offset: number): [Node, number] {
  let left = offset;
  const lines = linesOf(el);
  for (const [i, line] of lines.entries()) {
    if (i > 0) left -= 1;
    const length = line.textContent?.length ?? 0;
    if (left <= length || i === lines.length - 1) {
      const walker = el.ownerDocument.createTreeWalker(line, 4);
      let last: Node | null = null;
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        const size = t.nodeValue?.length ?? 0;
        if (left <= size) return [t, Math.max(0, left)];
        left -= size;
        last = t;
      }
      return last ? [last, last.nodeValue?.length ?? 0] : [line, 0];
    }
    left -= length;
  }
  return [el, 0];
}

export interface RichEdit {
  readonly nodeId: string;
  readonly el: HTMLElement;
  value(): RichValue;
  range(): [number, number];
  /** Takes over the selection as it is this moment; the browser reports changes late. */
  sync(): void;
  /** True while the selection covers every letter, or nothing in particular. */
  isWhole(): boolean;
  look(): RangeLook;
  /** Formats the selection; at a caret, what is typed next. */
  format(patch: TextFormatPatch, label: string, group?: string): void;
  /** Formats all of it, for changes that then live on the element. */
  strip(keys: (keyof TextFormat)[]): void;
  link(href: string | null): void;
  /** Takes every format off the selection, or off all of it at a caret. */
  clear(): void;
  step(direction: -1 | 1): void;
  /** Remembers a change made to the element itself, so that Ctrl+Z takes it back in order. */
  outside(change: NonNullable<State["outside"]>): void;
  select(from: number, to: number): void;
  /** Writes words where the caret is. */
  insert(words: string): void;
  focus(): void;
  end(commit: boolean): void;
}

export function beginRichEdit(options: RichEditOptions): RichEdit {
  const { el, node } = options;
  const doc = el.ownerDocument;
  const single = node.type === "heading";
  const originals = [...el.childNodes];
  const before = {
    editable: el.getAttribute("contenteditable"),
    whiteSpace: el.style.whiteSpace,
    spellcheck: el.getAttribute("spellcheck"),
    dir: el.getAttribute("dir"),
  };
  const text = node.props.text;
  const states: State[] = [
    {
      value: { text, runs: normalizeRuns(text, node.props.runs) },
      range: [0, text.length],
      label: "",
      at: 0,
    },
  ];
  let index = 0;
  let range: [number, number] = [0, text.length];
  /** Formatting chosen at a caret, for the next letters. */
  let pending: TextFormatPatch | null = null;
  let plainPaste = false;
  let composing = false;
  let done = false;
  let drawing = false;

  const value = () => states[index]!.value;

  const toDom = (item: RenderElement | string): Node => {
    if (typeof item === "string") return doc.createTextNode(item);
    const out = doc.createElement(item.tag);
    for (const [name, v] of Object.entries(item.attrs)) out.setAttribute(name, v);
    out.append(...item.children.map(toDom));
    return out;
  };
  const draw = () => {
    const { text, runs } = value();
    const props = { ...node.props, text, runs };
    const typed = { ...node, props } as TextNode;
    const items = text ? richMarkup(typed, options.around).map(toDom) : [];
    // The direction follows what is being typed, as it will once the edit is stored.
    const flows = resolveDirection(typed, options.around);
    if (flows.detected) {
      if (flows.dir) el.setAttribute("dir", flows.dir);
      else el.removeAttribute("dir");
    }
    drawing = true;
    el.replaceChildren(...(items.length > 0 ? items : [doc.createElement("br")]));
    drawing = false;
  };
  const showRange = () => {
    const sel = doc.getSelection();
    if (!sel) return;
    drawing = true;
    const [a, b] = [placeAt(el, range[0]), placeAt(el, range[1])];
    sel.setBaseAndExtent(a[0], a[1], b[0], b[1]);
    drawing = false;
  };
  const readRange = () => {
    const sel = doc.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const r = sel.getRangeAt(0);
    if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return;
    range = [
      offsetAt(el, r.startContainer, r.startOffset),
      offsetAt(el, r.endContainer, r.endOffset),
    ];
  };

  const push = (next: RichValue, at: [number, number], label: string, group?: string) => {
    const now = Date.now();
    const top = states[index]!;
    states.splice(index + 1);
    const state: State = { value: next, range: at, label, at: now, ...(group && { group }) };
    if (index > 0 && group && top.group === group && now - top.at < TYPING_PAUSE) {
      states[index] = state;
    } else {
      states.push(state);
      index = states.length - 1;
    }
    range = at;
    draw();
    showRange();
    options.onChange?.();
  };
  const step = (dir: -1 | 1) => {
    const leaving = states[index]!;
    if (!states[index + dir]) return;
    index += dir;
    if (dir < 0) leaving.outside?.undo();
    else states[index]!.outside?.redo();
    range = states[index]!.range;
    pending = null;
    draw();
    showRange();
    options.onChange?.();
  };

  /** The look new letters take at a place: that of the letter before, without growing a link. */
  const formatAt = (from: number, to: number): TextFormat | undefined => {
    const { text, runs } = value();
    const same = to > from ? from + 1 : from;
    let at = 0;
    let own: TextFormat = {};
    let after: TextFormat = {};
    for (const s of textSegments(text, runs)) {
      const end = at + s.text.length;
      if (at < same && end >= same) own = { ...s.format };
      if (at <= to && end > to) after = { ...s.format };
      at = end;
    }
    if (own.href && own.href !== after.href && to === from) {
      delete own.href;
      delete own.underline;
    }
    for (const [key, v] of Object.entries(pending ?? {})) {
      if (v === null) delete own[key as keyof TextFormat];
      else Object.assign(own, { [key]: v });
    }
    return Object.keys(own).length > 0 ? own : undefined;
  };
  const replace = (from: number, to: number, segments: TextSegment[], group?: string) => {
    const { text, runs } = value();
    let room = MAX[node.type] - (text.length - (to - from));
    const fitted = segments.flatMap((s) => {
      const part = s.text.slice(0, Math.max(0, room));
      room -= part.length;
      return part ? [{ ...s, text: part }] : [];
    });
    const length = fitted.reduce((n, s) => n + s.text.length, 0);
    if (length === 0 && from === to) return;
    push(
      spliceText(text, runs, from, to, fitted),
      [from + length, from + length],
      "Edit text",
      group,
    );
    pending = null;
  };
  const type = (raw: string, from: number, to: number) => {
    const text = cleanText(raw, single);
    const format = formatAt(from, to);
    // A space ends a burst of typing, so that Ctrl+Z goes back word by word.
    replace(from, to, [{ text, ...(format && { format }) }], /\s$/.test(text) ? "space" : "type");
  };

  /** Letters the browser wrote itself, such as those of an input method. */
  const readDom = () => {
    const { text, runs } = value();
    const formats = normalizeRuns(text, runs);
    const segments: TextSegment[] = [];
    for (const [i, line] of linesOf(el).entries()) {
      if (i > 0) segments.push({ text: "\n" });
      const walker = doc.createTreeWalker(line, 4);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        const mark = t.parentElement?.closest("[data-rune-run]")?.getAttribute("data-rune-run");
        const run = mark ? formats[Number(mark)] : undefined;
        const { start: _s, end: _e, ...format } = run ?? { start: 0, end: 0 };
        segments.push({
          text: cleanText(t.nodeValue ?? "", single),
          ...(run && { format }),
        });
      }
    }
    readRange();
    const next = joinSegments(segments);
    const max = MAX[node.type];
    if (next.text !== text) {
      const fitted = {
        text: next.text.slice(0, max),
        runs: normalizeRuns(next.text.slice(0, max), next.runs),
      };
      push(fitted, [Math.min(range[0], max), Math.min(range[1], max)], "Edit text", "type");
    }
  };

  const toggle = (kind: ToggleKind) => options.onToggle?.(kind);

  const onBeforeInput = (e: InputEvent) => {
    if (composing || e.inputType.includes("omposition")) return;
    e.preventDefault();
    readRange();
    const given = e.getTargetRanges?.()[0];
    let [from, to] = range;
    if (given && el.contains(given.startContainer) && el.contains(given.endContainer)) {
      from = offsetAt(el, given.startContainer, given.startOffset);
      to = offsetAt(el, given.endContainer, given.endOffset);
    }
    const data = () => e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
    switch (e.inputType) {
      case "insertText":
      case "insertReplacementText":
      case "insertFromYank":
        return type(data(), from, to);
      case "insertParagraph":
      case "insertLineBreak":
        return single ? undefined : type("\n", from, to);
      case "historyUndo":
        return step(-1);
      case "historyRedo":
        return step(1);
      case "formatBold":
        return toggle("bold");
      case "formatItalic":
        return toggle("italic");
      case "formatUnderline":
        return toggle("underline");
      case "formatStrikeThrough":
        return toggle("strike");
    }
    if (!e.inputType.startsWith("delete")) return;
    if (from === to && range[0] === range[1]) {
      // No range was named: one letter, which may be two units long.
      const { text } = value();
      if (e.inputType.endsWith("Forward")) {
        to = from + ([...text.slice(from, from + 2)][0]?.length ?? 0);
      } else {
        const last = [...text.slice(Math.max(0, from - 2), from)].at(-1);
        from -= last?.length ?? 0;
      }
    }
    replace(from, to, [], "delete");
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    e.stopPropagation();
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    plainPaste = mod && e.shiftKey && key === "v";
    const act = (fn: () => void) => {
      e.preventDefault();
      readRange();
      fn();
    };
    if (e.key === "Escape") act(() => finish(true));
    else if (e.key === "Enter" && (single || mod)) act(() => finish(true));
    else if (!mod || e.altKey) return;
    else if (key === "z") act(() => step(e.shiftKey ? 1 : -1));
    else if (key === "y") act(() => step(1));
    else if (key === "x" && e.shiftKey) act(() => toggle("strike"));
    else if (e.shiftKey) return;
    else if (key === "b") act(() => toggle("bold"));
    else if (key === "i") act(() => toggle("italic"));
    else if (key === "u") act(() => toggle("underline"));
    else if (key === "k") act(() => options.onLink?.());
  };
  const onCopy = (e: ClipboardEvent) => {
    readRange();
    const [from, to] = range;
    if (from === to || !e.clipboardData) return;
    e.preventDefault();
    const { text, runs } = value();
    const kept = spliceText(text, runs, to, text.length, []);
    const part = spliceText(kept.text, kept.runs, 0, from, []);
    e.clipboardData.setData("text/plain", part.text);
    e.clipboardData.setData(RUNE_TEXT, JSON.stringify(part));
    if (e.type === "cut") replace(from, to, []);
  };
  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    readRange();
    if (!e.clipboardData) return;
    const outer = formatAt(range[0], range[1]);
    const segments = pastedSegments(e.clipboardData, { single, plain: plainPaste }).map((s) => {
      const format = s.format ?? outer;
      return { text: s.text, ...(format && { format }) };
    });
    replace(range[0], range[1], segments);
  };
  const onSelection = () => {
    if (drawing || composing || done) return;
    const [a, b] = range;
    readRange();
    if (a === range[0] && b === range[1]) return;
    pending = null;
    options.onChange?.();
  };
  const onComposition = (e: Event) => {
    composing = e.type === "compositionstart";
    if (!composing) readDom();
  };
  const onInput = () => {
    if (!composing) readDom();
  };
  const prevent = (e: Event) => e.preventDefault();
  const stop = (e: Event) => e.stopPropagation();
  // The keyboard may move to a tool that works on this text; anywhere else ends the edit.
  const onBlur = () => {
    const { win } = second.getState();
    const left = Boolean(win) && !document.hasFocus();
    // The second window gets the keyboard a moment after this one lost it.
    setTimeout(
      () => {
        if (done || (doc.hasFocus() && doc.activeElement === el)) return;
        // What is pressed over there decides; see onOutside.
        if (left && win && !win.closed && win.document.hasFocus()) return;
        if (!isTextTool(document.activeElement)) finish(true);
      },
      left ? 200 : 0,
    );
  };
  const onFramePointer = (e: Event) => {
    if (!el.contains(e.target as Node)) finish(true);
  };
  const onOutside = (e: Event) => {
    if (!isTextTool(e.target) && e.target !== doc.defaultView?.frameElement) finish(true);
  };

  const listeners: [string, (e: never) => void][] = [
    ["keydown", onKeyDown],
    ["keyup", stop],
    ["beforeinput", onBeforeInput],
    ["input", onInput],
    ["compositionstart", onComposition],
    ["compositionend", onComposition],
    ["copy", onCopy],
    ["cut", onCopy],
    ["paste", onPaste],
    ["drop", prevent],
    ["blur", onBlur],
  ];

  /** Spaces at the ends, and typed markup, are not part of the words. */
  const tidy = (v: RichValue): RichValue => {
    let next = v;
    const cut = (from: number, to: number) => {
      if (to > from) next = spliceText(next.text, next.runs, from, to, []);
    };
    for (const m of [...v.text.matchAll(TAGS)].reverse()) cut(m.index, m.index + m[0].length);
    const end = next.text.search(single ? /\s+$/ : /\n+$/);
    if (end >= 0) cut(end, next.text.length);
    cut(0, (single ? /^\s*/ : /^\n*/).exec(next.text)![0].length);
    return next;
  };

  function finish(commit: boolean) {
    if (done) return;
    done = true;
    for (const [name, fn] of listeners) el.removeEventListener(name, fn as EventListener);
    doc.removeEventListener("selectionchange", onSelection);
    doc.removeEventListener("pointerdown", onFramePointer, true);
    stopPresses();
    document.removeEventListener("focusin", onOutside, true);
    // React's own nodes go back untouched before the document changes.
    el.replaceChildren(...originals);
    el.style.whiteSpace = before.whiteSpace;
    if (el.getAttribute("style") === "") el.removeAttribute("style");
    for (const [name, v] of [
      ["contenteditable", before.editable],
      ["spellcheck", before.spellcheck],
      ["dir", before.dir],
    ] as const) {
      if (v === null) el.removeAttribute(name);
      else el.setAttribute(name, v);
    }
    el.removeAttribute("data-rune-editing");
    doc.getSelection()?.removeAllRanges();
    const steps: TextStep[] = [];
    if (commit) {
      const same = (a: RichValue, b: RichValue) => JSON.stringify(a) === JSON.stringify(b);
      let last = states[0]!.value;
      const made = states.slice(1, index + 1).filter((s) => {
        const changed = !same(s.value, last);
        last = s.value;
        return changed;
      });
      for (const [i, s] of made.entries()) {
        const next = made[i + 1];
        // Typing without formatting in between is one step.
        if (next && next.label === "Edit text" && s.label === "Edit text") continue;
        steps.push({ value: next ? s.value : tidy(s.value), label: s.label });
      }
      const only = steps.length === 1 && same(steps[0]!.value, states[0]!.value);
      if (only) steps.pop();
    }
    options.onCommit(steps);
    options.onEnd();
  }

  el.setAttribute("contenteditable", "true");
  el.setAttribute("spellcheck", String(options.spelling ?? false));
  el.setAttribute("data-rune-editing", "");
  // Spaces show while they are typed; lines that must not wrap still do not.
  const flow = doc.defaultView?.getComputedStyle(el).whiteSpace ?? "";
  el.style.whiteSpace = flow === "nowrap" ? "pre" : "break-spaces";
  draw();
  el.focus({ preventScroll: true });
  showRange();
  for (const [name, fn] of listeners) el.addEventListener(name, fn as EventListener);
  doc.addEventListener("selectionchange", onSelection);
  doc.addEventListener("pointerdown", onFramePointer, true);
  const stopPresses = listenBoth("pointerdown", onOutside, true);
  document.addEventListener("focusin", onOutside, true);

  return {
    nodeId: node.id,
    el,
    value,
    range: () => range,
    sync: onSelection,
    isWhole: () => range[0] === range[1] || (range[0] === 0 && range[1] === value().text.length),
    look() {
      const { text, runs } = value();
      const own = rangeLook(text, runs, range[0], range[1]);
      for (const [key, v] of Object.entries(pending ?? {})) {
        if (v === null) delete own[key as keyof RangeLook];
        else Object.assign(own, { [key]: v });
      }
      return own;
    },
    format(patch, label, group) {
      onSelection();
      const { text, runs } = value();
      if (range[0] === range[1]) {
        pending = { ...pending, ...patch };
        options.onChange?.();
        return;
      }
      const next = formatRange(text, runs, range[0], range[1], patch);
      push({ text, runs: next }, range, label, group && `format:${group}`);
    },
    insert(words) {
      onSelection();
      type(words, range[0], range[1]);
    },
    strip(keys) {
      const { text, runs } = value();
      const patch = Object.fromEntries(keys.map((k) => [k, null])) as TextFormatPatch;
      const next = formatRange(text, runs, 0, text.length, patch);
      if (next.length !== runs.length || JSON.stringify(next) !== JSON.stringify(runs)) {
        push({ text, runs: next }, range, "Format text");
      }
    },
    link(href) {
      onSelection();
      const { text, runs } = value();
      const around = linkAround(runs, range[0]);
      const [from, to] =
        range[0] === range[1] && around ? [around.start, around.end] : [range[0], range[1]];
      if (from === to) return;
      const patch: TextFormatPatch = href
        ? { href, underline: true }
        : { href: null, underline: null };
      push(
        { text, runs: formatRange(text, runs, from, to, patch) },
        [from, to],
        href ? "Link" : "Remove link",
      );
    },
    clear() {
      onSelection();
      const { text, runs } = value();
      const patch = Object.fromEntries(TEXT_FORMAT_KEYS.map((k) => [k, null])) as TextFormatPatch;
      const [from, to] = range[0] === range[1] ? [0, text.length] : range;
      const next = formatRange(text, runs, from, to, patch);
      if (runs.length > 0) push({ text, runs: next }, range, "Clear formatting");
    },
    step,
    outside(change) {
      const v = value();
      states.splice(index + 1);
      states.push({ value: v, range, label: "Style", at: Date.now(), outside: change });
      index = states.length - 1;
    },
    select(from, to) {
      range = [from, to];
      showRange();
      options.onChange?.();
    },
    focus() {
      if (done) return;
      doc.defaultView?.focus();
      el.focus({ preventScroll: true });
      showRange();
    },
    end: finish,
  };
}
