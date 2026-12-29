/** The text being edited on the canvas, shared by the bar above it and the panel beside it. */

import { inheritedDirection } from "@rune/compiler";
import type { Operation, StyleKey, StyleProps } from "@rune/document";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";
import { type EditorStore, shownDoc } from "../../store/editor-store.ts";
import { run, styleTarget } from "../commands.ts";
import { storyPart } from "../editorial/story.ts";
import { panelView } from "../panels/view.ts";
import { useEditorStore } from "../store-context.tsx";
import {
  beginRichEdit,
  type RichEdit,
  type TextNode,
  type TextStep,
  type ToggleKind,
} from "./rich-edit.ts";
import { editing } from "./rich-view.tsx";

interface SessionState {
  session: RichEdit | null;
  /** Grows with every change of words, formatting or selection. */
  tick: number;
  /** The bar shows its link field. */
  linking: boolean;
}

const sessions = new WeakMap<EditorStore, StoreApi<SessionState>>();

export function textSession(store: EditorStore): StoreApi<SessionState> {
  let own = sessions.get(store);
  if (!own) {
    own = createStore<SessionState>(() => ({ session: null, tick: 0, linking: false }));
    sessions.set(store, own);
  }
  return own;
}

export const useTextSession = (): SessionState => useStore(textSession(useEditorStore()));

/** The document changes behind the steps of an edit, each its own undo step. */
export function commitSteps(store: EditorStore, nodeId: string, steps: readonly TextStep[]): void {
  for (const { value, label } of steps) {
    const { text, runs } = value;
    run(
      store,
      [
        {
          type: "node.updateProps",
          params: {
            nodeId,
            props: { text, ...(runs.length > 0 && { runs }) },
            ...(runs.length === 0 && { unset: ["runs"] }),
          },
        },
      ],
      label,
      label === "Edit text" ? `text:${nodeId}` : undefined,
    );
  }
}

/**
 * Changes the look of the whole element while its words are being edited. It is stored at once;
 * taking it back is part of the edit's own undo.
 */
export function styleElement(
  store: EditorStore,
  session: RichEdit,
  set: StyleProps,
  unset: StyleKey[],
  label: string,
  group?: string,
): void {
  const nodeId = session.nodeId;
  const before = store.getState().history;
  const op: Operation = {
    type: "node.updateStyle",
    params: { nodeId, target: styleTarget(store), set, ...(unset.length > 0 && { unset }) },
  };
  if (!run(store, [op], label, group && `textbar:${nodeId}:${group}`)) return;
  const merged = store.getState().history.past.length === before.past.length;
  if (merged) return;
  session.outside({
    undo: () => store.getState().undo(),
    redo: () => store.getState().redo(),
  });
}

const cssWeight = (el: HTMLElement) =>
  Number(el.ownerDocument.defaultView?.getComputedStyle(el).fontWeight) || 400;

/** Bold, italic, underline and strike for the selection, the next letters or the whole element. */
export function toggleFormat(store: EditorStore, session: RichEdit, kind: ToggleKind): void {
  session.sync();
  const css = session.el.ownerDocument.defaultView!.getComputedStyle(session.el);
  const look = session.look();
  const [from, to] = session.range();
  const whole = from !== to && session.isWhole();
  const label = { bold: "Bold", italic: "Italic", underline: "Underline", strike: "Strikethrough" }[
    kind
  ];
  if (kind === "bold") {
    const base = cssWeight(session.el);
    const now = look.weight === "mixed" ? 400 : (look.weight ?? base);
    const next = now >= 600 ? 400 : 700;
    if (whole) {
      session.strip(["weight"]);
      styleElement(store, session, { fontWeight: next }, [], label);
      return;
    }
    // Back to the element's own weight needs no formatting at all.
    session.format({ weight: next >= 600 === base >= 600 ? null : next }, label);
    return;
  }
  if (kind === "italic") {
    const base = css.fontStyle === "italic";
    const now = look.italic === "mixed" ? false : (look.italic ?? base);
    if (whole) {
      session.strip(["italic"]);
      styleElement(store, session, { fontStyle: now ? "normal" : "italic" }, [], label);
      return;
    }
    session.format({ italic: !now === base ? null : !now }, label);
    return;
  }
  const line = kind === "underline" ? "underline" : "line-through";
  const ofElement = css.textDecorationLine.includes(line);
  if (ofElement) {
    // Lines drawn by the element cannot be taken from some of its letters, so they move to the rest.
    const { text } = session.value();
    styleElement(store, session, { textDecoration: "none" }, [], label);
    if (!whole && from !== to) {
      if (from > 0) {
        session.select(0, from);
        session.format({ [kind]: true }, label);
      }
      if (to < text.length) {
        session.select(to, text.length);
        session.format({ [kind]: true }, label);
      }
      session.select(from, to);
    }
    return;
  }
  session.format({ [kind]: look[kind] === true ? null : true }, label);
}

/** Starts editing the words of a text or heading on the canvas. */
export function beginTextEdit(
  store: EditorStore,
  el: HTMLElement,
  node: TextNode,
  onEnd: () => void,
  /** The element was drawn again and may have another size. */
  onDraw: () => void,
): RichEdit {
  const state = textSession(store);
  // A linked box holds only its part of a longer text.
  const part = storyPart(shownDoc(store.getState()), node.id);
  let shown = (part?.node ?? node).props.text;
  let box = "";
  const drawn = () => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const next = `${left} ${top} ${width} ${height}`;
    if (next !== box) onDraw();
    box = next;
  };
  let since = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tell = () => {
    clearTimeout(timer);
    since = 0;
    if (state.getState().session?.nodeId !== node.id) return;
    shown = state.getState().session?.value().text ?? shown;
    state.setState((s) => ({ tick: s.tick + 1 }));
  };
  const session = beginRichEdit({
    el,
    node: part?.node ?? node,
    around: inheritedDirection(shownDoc(store.getState()), node),
    spelling: panelView.getState().spelling,
    onCommit: (steps) => {
      // The canvas may draw the element again from here on.
      editing.delete(node.id);
      clearTimeout(timer);
      state.setState({ session: null, linking: false });
      commitSteps(store, part?.headId ?? node.id, part ? steps.map(part.whole) : steps);
    },
    onEnd,
    onChange: () => {
      // Letters must never wait for the tools beside them, which follow in the pauses of typing.
      const now = Date.now();
      if (state.getState().session?.value().text === shown) tell();
      else {
        since ||= now;
        clearTimeout(timer);
        timer = setTimeout(tell, Math.max(0, Math.min(90, since + 400 - now)));
      }
      drawn();
    },
    onLink: () => state.setState({ linking: true }),
    onToggle: (kind) => {
      const { session } = state.getState();
      if (session) toggleFormat(store, session, kind);
    },
  });
  editing.add(node.id);
  state.setState((s) => ({ session, tick: s.tick + 1, linking: false }));
  return session;
}
