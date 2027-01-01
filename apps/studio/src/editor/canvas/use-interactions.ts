/** Pointer, keyboard, clipboard and drop wiring for the canvas (frame document and overlay). */

import { applyOverride, looksLikeTable, parseTable } from "@rune/document";
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IMAGE_ACCEPT } from "../../features/assets/import.ts";
import { openFiles } from "../../open/open-files.ts";
import { getPlatform } from "../../platform/index.ts";
import { pinchAsWheel } from "../../platform/web-pinch.ts";
import { shownDoc } from "../../store/editor-store.ts";
import { watchPointer } from "../../store/gesture.ts";
import { hold } from "../../touch/state.ts";
import { type Surface, touchSurface } from "../../touch/surface.ts";
import { copySelection, cutSelection, parseClipboard, paste, readClipboard } from "../clipboard.ts";
import { run } from "../commands.ts";
import { insertTable, openCell } from "../editorial/commands.ts";
import { editorExtensions } from "../extensions.ts";
import { type Point, type Rect, rectFromPoints } from "../geometry/rect.ts";
import { TYPED_KEY } from "../geometry/typed.ts";
import { centrePlacement, type Placement } from "../insert.ts";
import { panelView } from "../panels/view.ts";
import { handleProjectKey } from "../project-keys.ts";
import { isFree, viewArtboard, viewRootId } from "../selection.ts";
import { handleEditorKey, isTypingTarget } from "../shortcuts.ts";
import { useEditorStore } from "../store-context.tsx";
import { beginTextEdit } from "../text/session.ts";
import { drawGesture, pencilGesture } from "./draw-gestures.ts";
import { applyPaint, sampleAt } from "./eyedropper.ts";
import {
  containerAt,
  flowPlace,
  flows,
  type Gesture,
  type GestureEnv,
  isLocked,
  type Modifiers,
  marqueeGesture,
  moveGesture,
  NO_PREVIEW,
  type Preview,
  reorderGesture,
  selectedTopLevel,
} from "./gestures.ts";
import { beginInlineEdit, editableText, type InlineEditHandle } from "./inline-edit.ts";
import { pickAt, stepInto } from "./pick.ts";

const DRAG_THRESHOLD = 3;
/** What a finger can take hold of, though it is drawn far smaller than a finger. */
const GRIPS = [
  ".turn-knob",
  ".handle",
  ".edge",
  ".radius-dot",
  ".pad i",
  ".gap i",
  ".space",
  ".repeat-handle",
  ".frame-handle",
  ".connector-handle",
].join();

interface Options {
  /** Page shown by a frame document. */
  keyOf: (doc: Document) => string | undefined;
  /** Moves dragged nodes into the frame under the release point, if it is another one. */
  transfer: (
    ids: readonly string[],
    point: Point,
    start: Point,
    cancelPreview: () => void,
  ) => boolean;
  iframeRef: RefObject<HTMLIFrameElement | null>;
  scrollRef: RefObject<HTMLElement | null>;
  scale: number;
  env: () => GestureEnv | null;
  measure: () => void;
  setHover: (id: string | null) => void;
  openMenu: (at: { x: number; y: number }) => void;
  report: (messages: string[]) => void;
  /** Zoom keys and ctrl+wheel. */
  zoomKey: (e: KeyboardEvent) => boolean;
  zoomWheel: (deltaY: number, client: Point) => void;
  /** Two fingers move and zoom the view. */
  pinch: Surface["view"];
  /** Zoom tool: a click steps at a point, a drag shows a part of the page. */
  zoomClick: (point: Point, out: boolean) => void;
  zoomRect: (rect: Rect) => void;
  /** Text editing began (with its element) or ended. */
  onEditing: (id: string | null) => void;
}

export function useInteractions(options: Options) {
  const store = useEditorStore();
  const latest = useRef(options);
  latest.current = options;
  const [preview, setPreview] = useState<Preview>(NO_PREVIEW);
  const [panning, setPanning] = useState(false);
  const space = useRef(false);
  const active = useRef<Gesture | null>(null);
  const [dragging, setDragging] = useState(false);
  /** Last position of the gesture in progress, so that keys can change it without a movement. */
  const at_ = useRef<{ point: Point; mods: Modifiers } | null>(null);
  const typed = useRef("");
  const editRef = useRef<InlineEditHandle | null>(null);
  /** Removes the listeners of the gesture in progress. */
  const stop = useRef<(() => void) | null>(null);

  const finish = useCallback(() => {
    stop.current?.();
    stop.current = null;
    active.current = null;
    at_.current = null;
    typed.current = "";
    setDragging(false);
    setPreview(NO_PREVIEW);
    latest.current.measure();
  }, []);

  const cancel = useCallback(() => {
    if (!active.current) return false;
    active.current.cancel();
    finish();
    return true;
  }, [finish]);

  /** Moves the gesture in progress to where the pointer is, with the keys held now. */
  const advance = useCallback((point: Point, keys: Modifiers) => {
    const gesture = active.current;
    if (!gesture) return;
    const mods: Modifiers = {
      shiftKey: keys.shiftKey,
      altKey: keys.altKey,
      ctrlKey: keys.ctrlKey || Boolean(keys.metaKey),
      space: space.current,
      ...(typed.current && { typed: typed.current }),
    };
    at_.current = { point, mods };
    setPreview(gesture.move(point, mods));
    latest.current.measure();
  }, []);
  const commit = useCallback(() => {
    const gesture = active.current;
    const last = at_.current;
    if (!gesture || !last) return false;
    gesture.end(last.point, last.mods);
    finish();
    return true;
  }, [finish]);

  /** Page coordinates of a pointer event from the frame or from the editor window. */
  const pointOf = useCallback((e: PointerEvent | React.PointerEvent | MouseEvent): Point => {
    const { iframeRef, scale } = latest.current;
    const frame = iframeRef.current;
    const inFrame = (e.target as Node | null)?.ownerDocument === frame?.contentDocument;
    if (inFrame || !frame) return { x: e.clientX, y: e.clientY };
    const r = frame.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  }, []);

  /**
   * Follows the pointer on `target` until release. `make` runs on the first real movement;
   * `click` runs instead when the pointer never moved.
   */
  const follow = useCallback(
    (
      target: Element,
      down: PointerEvent,
      make: () => Gesture | null,
      click?: () => void,
      threshold = DRAG_THRESHOLD,
    ) => {
      cancel();
      const start = { x: down.screenX, y: down.screenY };
      let gesture: Gesture | null = null;
      const inFrame = target.ownerDocument !== document;
      const at = (e: PointerEvent): Point => {
        const { iframeRef, scale } = latest.current;
        if (inFrame) return { x: e.clientX, y: e.clientY };
        const r = iframeRef.current!.getBoundingClientRect();
        return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
      };
      const move = (event: Event) => {
        const e = event as PointerEvent;
        if (!gesture) {
          if (Math.hypot(e.screenX - start.x, e.screenY - start.y) < threshold) return;
          gesture = make();
          if (!gesture) return;
          active.current = gesture;
          setDragging(true);
          hold(target, down.pointerId);
        }
        advance(at(e), e);
      };
      const up = (event: Event) => {
        const e = event as PointerEvent;
        if (gesture) {
          advance(at(e), e);
          commit();
        } else {
          click?.();
          finish();
        }
      };
      const lost = () => cancel() || finish();
      target.addEventListener("pointermove", move);
      target.addEventListener("pointerup", up);
      target.addEventListener("pointercancel", lost);
      stop.current = () => {
        target.removeEventListener("pointermove", move);
        target.removeEventListener("pointerup", up);
        target.removeEventListener("pointercancel", lost);
      };
    },
    [cancel, finish, advance, commit],
  );

  const pan = useCallback(
    (target: Element, down: PointerEvent) => {
      const scroll = latest.current.scrollRef.current;
      if (!scroll) return;
      const start = { x: down.screenX, y: down.screenY };
      const from = { left: scroll.scrollLeft, top: scroll.scrollTop };
      follow(
        target,
        down,
        () => ({
          move: () => NO_PREVIEW,
          end() {},
          cancel() {},
        }),
        undefined,
        0,
      );
      const move = (e: Event) => {
        const p = e as PointerEvent;
        scroll.scrollLeft = from.left - (p.screenX - start.x);
        scroll.scrollTop = from.top - (p.screenY - start.y);
      };
      target.addEventListener("pointermove", move);
      const remove = stop.current;
      stop.current = () => {
        target.removeEventListener("pointermove", move);
        remove?.();
      };
    },
    [follow],
  );

  const startHandle = useCallback(
    (
      e: React.PointerEvent,
      make: (env: GestureEnv, start: Point) => Gesture | null,
      capture: Element,
    ) => {
      const env = latest.current.env();
      if (!env || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const start = pointOf(e);
      follow(capture, e.nativeEvent, () => make(env, start), undefined, 1);
      hold(capture, e.pointerId);
    },
    [follow, pointOf],
  );

  /** Fingers, on the surface and in every frame. ADR-0038. */
  const touch = useMemo(
    () =>
      touchSurface(() => ({
        view: latest.current.pinch,
        undo: () => editRef.current || store.getState().undo(),
        redo: () => editRef.current || store.getState().redo(),
        own: (target) => Boolean(editRef.current && target.closest("[data-rune-editing]")),
        draws: () => store.getState().tool === "pencil",
        grips: GRIPS,
      })),
    [store],
  );
  useEffect(() => {
    const scroll = latest.current.scrollRef.current;
    return scroll ? touch.attach(scroll) : undefined;
  }, [touch]);

  const pickImage = useCallback(
    async (place: Placement) => {
      const file = await getPlatform().files.open(IMAGE_ACCEPT);
      if (file) latest.current.report(await openFiles([file], { store, place }));
      store.getState().setTool("select");
    },
    [store],
  );

  const dropFiles = useCallback(
    async (dropped: File[], point: Point | null) => {
      const env = latest.current.env();
      if (dropped.length === 0) return;
      // The page is a frame, and a file dropped or pasted there is no `File` of this window.
      const files = dropped.map((f) => new File([f], f.name, f));
      let place: Placement = centrePlacement(store, "image");
      if (point && env) {
        const containerId = containerAt(env, point, ["image"]);
        place = {
          containerId,
          at: point,
          ...(containerId &&
            flows(store, containerId) && { index: flowPlace(env, containerId, point).index }),
        };
      }
      latest.current.report(await openFiles(files, { store, place }));
    },
    [store],
  );

  // Window-level keys: Escape cancels a gesture, space pans, zoom shortcuts; clipboard events.
  const keyHandlers = useCallback(
    (docs: Document[]) => {
      const onKeyDown = (event: Event) => {
        const e = event as KeyboardEvent;
        if (e.key === "Escape" && cancel()) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (active.current && at_.current) {
          const { point } = at_.current;
          const use = () => {
            e.preventDefault();
            e.stopPropagation();
          };
          if (e.key === "Enter") {
            use();
            commit();
            return;
          }
          if (e.key === "Backspace" || (!e.ctrlKey && !e.metaKey && TYPED_KEY.test(e.key))) {
            use();
            typed.current =
              e.key === "Backspace"
                ? typed.current.slice(0, -1)
                : (typed.current + e.key).slice(0, 12);
            return advance(point, e);
          }
          if (e.key === " ") {
            use();
            space.current = true;
            return;
          }
          // No other key may change the document in the middle of a drag.
          use();
          if (["Shift", "Alt", "Control", "Meta"].includes(e.key) || active.current.key?.(e.key)) {
            advance(point, e);
          }
          return;
        }
        if (e.key === "Alt") {
          // Held to measure; keep the browser's menu from taking focus.
          e.preventDefault();
          store.getState().setMeasuring(true);
          return;
        }
        if (isTypingTarget(e.target)) return;
        if (latest.current.zoomKey(e)) return e.preventDefault();
        const el = e.target as Element | null;
        if (e.key === " " && !el?.closest?.("button, a, [role], input, select")) {
          e.preventDefault();
          space.current = true;
          setPanning(true);
        }
      };
      const onKeyUp = (event: Event) => {
        const e = event as KeyboardEvent;
        const { key } = e;
        if (active.current && at_.current && ["Shift", "Alt", "Control"].includes(key)) {
          advance(at_.current.point, e);
        }
        if (key === "Alt") return store.getState().setMeasuring(false);
        if (key !== " ") return;
        space.current = false;
        setPanning(false);
      };
      const onCopy = (event: Event) => {
        const e = event as ClipboardEvent;
        if (isTypingTarget(e.target) || document.querySelector("[role='dialog']")) return;
        // Selected page text (in the inspector, say) keeps the normal behaviour.
        if ((e.target as Node).ownerDocument?.getSelection()?.toString()) return;
        const text = e.type === "cut" ? cutSelection(store) : copySelection(store);
        if (text === null) return;
        e.clipboardData?.setData("text/plain", text);
        e.preventDefault();
      };
      const onPaste = (event: Event) => {
        const e = event as ClipboardEvent;
        if (isTypingTarget(e.target) || document.querySelector("[role='dialog']")) return;
        const files = [...(e.clipboardData?.files ?? [])];
        e.preventDefault();
        if (files.length > 0) return void dropFiles(files, null);
        const text = e.clipboardData?.getData("text/plain") ?? "";
        // Cells copied from a spreadsheet become a table.
        if (looksLikeTable(text)) {
          return void insertTable(store, parseTable(text, { delimiter: "\t" }).rows);
        }
        paste(store, parseClipboard(text) ?? readClipboard());
      };
      const listeners: [string, (e: Event) => void, boolean][] = [
        ["keydown", onKeyDown, true],
        ["keyup", onKeyUp, true],
        ["copy", onCopy, false],
        ["cut", onCopy, false],
        ["paste", onPaste, false],
      ];
      for (const d of docs)
        for (const [type, fn, capture] of listeners) d.addEventListener(type, fn, capture);
      return () => {
        for (const d of docs)
          for (const [type, fn, capture] of listeners) d.removeEventListener(type, fn, capture);
      };
    },
    [store, cancel, dropFiles, advance, commit],
  );

  useEffect(() => {
    const onBlur = () => {
      space.current = false;
      setPanning(false);
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      latest.current.zoomWheel(e.deltaY, { x: e.clientX, y: e.clientY });
    };
    const scroll = latest.current.scrollRef.current;
    // A release outside the window (Alt+Tab) never arrives here.
    const release = () => store.getState().setMeasuring(false);
    window.addEventListener("blur", release);
    const unbind = keyHandlers([document]);
    window.addEventListener("blur", onBlur);
    scroll?.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      unbind();
      window.removeEventListener("blur", release);
      window.removeEventListener("blur", onBlur);
      scroll?.removeEventListener("wheel", onWheel);
    };
  }, [keyHandlers, store]);

  const editors = useRef(new Map<Document, (id: string) => boolean>());
  const editText = useCallback((id: string) => {
    const frame = latest.current.iframeRef.current?.contentDocument;
    return (frame && editors.current.get(frame)?.(id)) ?? false;
  }, []);
  const editText_ = useRef(editText);

  // The frame document: selection, direct manipulation, inline text, context menu and drops.
  /** Attaches the editor to one frame document; returns the matching detach. */
  const bind = useCallback(
    (frame: Document) => {
      const nodeEl = (target: EventTarget | null) =>
        (target as Element | null)?.closest?.<HTMLElement>("[data-rune-id]") ?? null;
      const idOf = (target: EventTarget | null) =>
        nodeEl(target)?.getAttribute("data-rune-id") ?? null;
      const editing = (target: EventTarget | null) =>
        Boolean(editRef.current && (target as Element | null)?.closest?.("[data-rune-editing]"));

      /** The frame the pointer is in becomes the page being edited. */
      const activate = () => {
        const key = latest.current.keyOf(frame);
        const state = store.getState();
        if (key && (key !== state.activePageId || state.frames.length > 0)) {
          if (key === state.activePageId) state.selectFrames([]);
          else state.setActivePage(key);
        }
      };

      const onPointerDown = (e: PointerEvent) => {
        if (editing(e.target)) return;
        const root = frame.documentElement;
        if (
          e.button === 1 ||
          (e.button === 0 && (space.current || store.getState().tool === "hand"))
        ) {
          e.preventDefault();
          return pan(root, e);
        }
        if (e.button !== 0) return;
        // Give the keyboard back to the canvas.
        if (isTypingTarget(document.activeElement)) (document.activeElement as HTMLElement).blur();
        activate();
        const env = latest.current.env();
        if (!env) return;
        const point = { x: e.clientX, y: e.clientY };
        const state = store.getState();
        const { tool, doc, selected } = state;
        if (tool === "zoom") {
          e.preventDefault();
          return follow(
            root,
            e,
            () => {
              let rect: Rect | null = null;
              return {
                move(p) {
                  rect = rectFromPoints(point, p);
                  return { ...NO_PREVIEW, marquee: rect };
                },
                end: () => rect && latest.current.zoomRect(rect),
                cancel() {},
              };
            },
            () => latest.current.zoomClick(point, e.altKey),
          );
        }
        if (tool === "eyedropper") {
          e.preventDefault();
          const sample = sampleAt(doc, frame, point);
          if (sample) applyPaint(store, sample.paint, e.shiftKey ? "stroke" : "fill");
          if (!state.toolLocked) state.setTool("select");
          return setPreview(NO_PREVIEW);
        }
        if (tool === "pencil") {
          e.preventDefault();
          const gesture = pencilGesture(env, point);
          return follow(root, e, () => gesture, undefined, 1);
        }
        if (tool === "image") {
          e.preventDefault();
          // A dragged box gives the picture its size.
          const place = (p: Point) => {
            const rect = rectFromPoints(point, p);
            const containerId = containerAt(env, point, ["image"]);
            const sized = rect.w > 8 && rect.h > 8;
            void pickImage({
              containerId,
              at: sized ? rect : point,
              ...(sized && { size: { w: rect.w, h: rect.h } }),
              ...(containerId &&
                flows(store, containerId) && { index: flowPlace(env, containerId, point).index }),
            });
          };
          return follow(
            root,
            e,
            () => ({
              move: (p) => ({ ...NO_PREVIEW, draft: rectFromPoints(point, p) }),
              end: place,
              cancel() {},
            }),
            () => place(point),
          );
        }
        if (tool !== "select" && tool !== "hand" && tool !== "scale") {
          e.preventDefault();
          const gesture = drawGesture(env, tool, point, (made) => {
            // Words are typed right away, as with any text tool.
            if (tool === "text") requestAnimationFrame(() => editText_.current(made));
          });
          return follow(
            root,
            e,
            () => gesture,
            () => gesture.end(point, e),
          );
        }

        const hit = idOf(e.target);
        // A group is taken as a whole until it is entered; Ctrl reaches through.
        const id = hit && (e.ctrlKey || e.metaKey ? hit : pickAt(doc, hit, state.selection));
        const node = id ? doc.nodes[id] : undefined;
        const background =
          !node ||
          (node.type === "section" &&
            node.parentId === viewRootId(state) &&
            // On a page, a section that is already selected is dragged to another place.
            (Boolean(viewArtboard(state)) || !selected.includes(node.id)));
        if (background) {
          return follow(
            root,
            e,
            () => marqueeGesture(env, point, e.shiftKey, id),
            () => (e.shiftKey && id ? state.toggleSelect(id) : state.select(id)),
          );
        }
        if (e.shiftKey) {
          e.preventDefault();
          if (id) state.toggleSelect(id);
          return;
        }
        if (!id) return state.select(null);
        const wasSelected = selected.includes(id);
        if (!wasSelected) state.select(id);
        follow(
          root,
          e,
          () => {
            const ids = selectedTopLevel(store).filter((i) => !isLocked(env, i));
            const nodes = store.getState().doc.nodes;
            const inner =
              ids.length > 0 && ids.every((i) => isFree(nodes[i]))
                ? moveGesture(env, ids, point)
                : ids.length === 1
                  ? reorderGesture(env, ids[0]!)
                  : null;
            if (!inner) return null;
            return {
              ...inner,
              end(p, mods) {
                // A copy, or a distance that was typed, stays in this frame.
                if (mods.altKey || mods.typed) return inner.end(p, mods);
                // Over another frame: drop the preview and move the elements there instead.
                if (!latest.current.transfer(ids, p, point, () => inner.cancel()))
                  inner.end(p, mods);
              },
            };
          },
          // A plain click on one of several selected nodes narrows the selection to it.
          () => wasSelected && selected.length > 1 && store.getState().select(id),
        );
      };
      const onClick = (e: MouseEvent) => {
        // Links never navigate inside the canvas; clicks in edited text belong to the caret.
        if (!editing(e.target)) e.preventDefault();
      };
      const onDblClick = (e: MouseEvent) => {
        if (editRef.current) return;
        activate();
        const id = idOf(e.target);
        const { doc, editComponent, select, selection } = store.getState();
        const inner = id && !e.ctrlKey && !e.metaKey ? stepInto(doc, id, selection) : null;
        if (inner) {
          e.preventDefault();
          return select(inner);
        }
        const node = id ? doc.nodes[id] : undefined;
        if (!id || !node) return;
        e.preventDefault();
        if (openCell(store, id, e.target)) return;
        if ((node.type === "vector" || node.type === "icon") && editorExtensions.vectorEditor) {
          if (node.props.assetId) store.getState().editVector(node.props.assetId);
          return;
        }
        if (node.type === "image" && node.props.assetId) {
          return store.getState().editPhoto(node.props.assetId);
        }
        if (node.type === "instance") {
          const inner = (e.target as Element).closest<HTMLElement>(
            "[data-rune-part], [data-rune-inner]",
          );
          const innerId =
            inner?.getAttribute("data-rune-part") ?? inner?.getAttribute("data-rune-inner") ?? "";
          const original = doc.nodes[innerId];
          const said = shownDoc(store.getState()).nodes;
          const holder = said[id];
          const shown =
            original &&
            holder?.type === "instance" &&
            applyOverride(said[innerId] ?? original, holder.props.overrides?.[innerId]);
          if (!inner || !shown || !editableText(shown))
            return editComponent(node.props.componentId);
          return startEdit(inner, shown.type, (text) => {
            const current = store.getState().doc.nodes[id];
            if (current?.type !== "instance" || text === editableText(shown)?.value) return;
            const overrides = { ...current.props.overrides };
            overrides[innerId] = { ...overrides[innerId], text };
            run(
              store,
              [{ type: "node.updateProps", params: { nodeId: id, props: { overrides } } }],
              "Edit text",
              `text:${id}:${innerId}`,
            );
          });
        }
        editNode(id);
      };
      /** Starts typing in a text, heading, button or link of this frame. */
      const editNode = (id: string): boolean => {
        const node = shownDoc(store.getState()).nodes[id];
        const el = frame.querySelector<HTMLElement>(`[data-rune-id="${id}"]`);
        if (editRef.current || !el || !node || !editableText(node)) return false;
        const env = latest.current.env();
        if (env && isLocked(env, id)) return false;
        store.getState().select(id);
        latest.current.onEditing(id);
        if (node.type === "text" || node.type === "heading") {
          latest.current.setHover(null);
          editRef.current = beginTextEdit(
            store,
            el,
            node,
            () => {
              editRef.current = null;
              latest.current.onEditing(null);
            },
            () => latest.current.measure(),
          );
          return true;
        }
        startEdit(el, node.type, (text) => {
          const current = shownDoc(store.getState()).nodes[id];
          const info = current && editableText(current);
          if (!info || text === info.value) return;
          run(
            store,
            [{ type: "node.updateProps", params: { nodeId: id, props: { [info.key]: text } } }],
            "Edit text",
            `text:${id}`,
          );
        });
        return true;
      };
      editors.current.set(frame, editNode);
      const startEdit = (
        el: HTMLElement,
        type: Parameters<typeof beginInlineEdit>[0]["type"],
        onCommit: (text: string) => void,
      ) => {
        latest.current.setHover(null);
        editRef.current = beginInlineEdit({
          el,
          type,
          spelling: panelView.getState().spelling,
          onCommit,
          onEnd() {
            editRef.current = null;
            latest.current.onEditing(null);
          },
        });
      };
      const onMove = (e: PointerEvent) => {
        if (editRef.current || active.current) return;
        const { tool, doc, selection } = store.getState();
        if (tool === "eyedropper") {
          const point = { x: e.clientX, y: e.clientY };
          const sample = sampleAt(doc, frame, point);
          return setPreview(
            sample
              ? { ...NO_PREVIEW, sample: { point, color: sample.hex, label: sample.label } }
              : NO_PREVIEW,
          );
        }
        const hit = idOf(e.target);
        latest.current.setHover(hit && !e.ctrlKey ? pickAt(doc, hit, selection) : hit);
      };
      const onOut = (e: MouseEvent) => {
        if (e.relatedTarget) return;
        latest.current.setHover(null);
        if (store.getState().tool === "eyedropper") setPreview(NO_PREVIEW);
      };
      const onKey = (e: KeyboardEvent) =>
        void (handleProjectKey(store, e) || handleEditorKey(store, e));
      // Ctrl+wheel over a frame zooms about the pointer.
      const onWheel = (e: WheelEvent) => {
        const el = frame.defaultView?.frameElement;
        if ((!e.ctrlKey && !e.metaKey) || !el) return;
        e.preventDefault();
        const r = el.getBoundingClientRect();
        const { scale } = latest.current;
        latest.current.zoomWheel(e.deltaY, {
          x: r.left + e.clientX * scale,
          y: r.top + e.clientY * scale,
        });
      };
      const prevent = (e: Event) => e.preventDefault();
      const onContext = (e: MouseEvent) => {
        if (editing(e.target)) return;
        e.preventDefault();
        activate();
        const { select, selected, selection } = store.getState();
        const keyboard = e.button !== 2 && e.clientX === 0 && e.clientY === 0;
        const hit = idOf(e.target);
        const under = hit && pickAt(store.getState().doc, hit, selection);
        // A press inside what is selected is about the selection.
        const id = keyboard || (hit && selected.includes(hit)) ? (hit ?? selection) : under;
        if (id && !selected.includes(id)) select(id);
        const { iframeRef, scale } = latest.current;
        const r = iframeRef.current!.getBoundingClientRect();
        const box = keyboard && id ? nodeEl(e.target)?.getBoundingClientRect() : null;
        latest.current.openMenu({
          x: r.left + (box?.left ?? e.clientX) * scale,
          y: r.top + (box?.top ?? e.clientY) * scale,
        });
      };
      const onDragOver = (e: DragEvent) => {
        if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
      };
      const onDrop = (e: DragEvent) => {
        e.preventDefault();
        activate();
        void dropFiles([...(e.dataTransfer?.files ?? [])], { x: e.clientX, y: e.clientY });
      };

      const listeners: [string, (e: never) => void, boolean?][] = [
        ["pointerdown", onPointerDown],
        ["click", onClick, true],
        ["dblclick", onDblClick, true],
        ["pointermove", onMove],
        ["mouseout", onOut],
        ["keydown", onKey],
        ["submit", prevent, true],
        ["dragstart", prevent, true],
        ["contextmenu", onContext],
        ["dragover", onDragOver],
        ["drop", onDrop],
      ];
      for (const [type, fn, capture] of listeners) {
        frame.addEventListener(type, fn as EventListener, capture);
      }
      frame.addEventListener("wheel", onWheel, { passive: false });
      const unbindPinch = pinchAsWheel(frame);
      const unbindKeys = keyHandlers([frame]);
      const unbindTouch = touch.attach(frame);
      const unwatch = watchPointer(frame);
      return () => {
        unwatch();
        unbindTouch();
        if (editRef.current && frame.querySelector("[data-rune-editing]"))
          editRef.current.end(false);
        unbindKeys();
        unbindPinch();
        editors.current.delete(frame);
        frame.removeEventListener("wheel", onWheel);
        for (const [type, fn, capture] of listeners) {
          frame.removeEventListener(type, fn as EventListener, capture);
        }
      };
    },
    [store, follow, pan, pickImage, keyHandlers, dropFiles, touch],
  );

  return {
    preview,
    dragging,
    editText,
    setPreview,
    panning,
    space,
    follow,
    pan,
    startHandle,
    dropFiles,
    pickImage,
    pointOf,
    bind,
  };
}
