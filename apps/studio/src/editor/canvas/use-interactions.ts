/** Pointer, keyboard, clipboard and drop wiring for the canvas (frame document and overlay). */

import { applyOverride } from "@rune/document";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { FONT_ACCEPT, IMAGE_ACCEPT } from "../../features/assets/import.ts";
import { getPlatform } from "../../platform/index.ts";
import { copySelection, cutSelection, parseClipboard, paste, readClipboard } from "../clipboard.ts";
import { run } from "../commands.ts";
import { editorExtensions } from "../extensions.ts";
import type { Point } from "../geometry/rect.ts";
import type { Handle } from "../geometry/resize.ts";
import { centrePlacement, insertImageFiles, type Placement } from "../insert.ts";
import { isFree, viewArtboard, viewRootId } from "../selection.ts";
import { handleEditorKey, isTypingTarget } from "../shortcuts.ts";
import { useEditorStore } from "../store-context.tsx";
import {
  containerAt,
  drawGesture,
  flowPlace,
  type Gesture,
  type GestureEnv,
  marqueeGesture,
  moveGesture,
  NO_PREVIEW,
  type Preview,
  reorderGesture,
  resizeGesture,
  rotateGesture,
  selectedTopLevel,
} from "./gestures.ts";
import { beginInlineEdit, editableText, type InlineEditHandle } from "./inline-edit.ts";

const DRAG_THRESHOLD = 3;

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
}

export function useInteractions(options: Options) {
  const store = useEditorStore();
  const latest = useRef(options);
  latest.current = options;
  const [preview, setPreview] = useState<Preview>(NO_PREVIEW);
  const [panning, setPanning] = useState(false);
  const space = useRef(false);
  const active = useRef<Gesture | null>(null);
  const editRef = useRef<InlineEditHandle | null>(null);
  /** Removes the listeners of the gesture in progress. */
  const stop = useRef<(() => void) | null>(null);

  const finish = useCallback(() => {
    stop.current?.();
    stop.current = null;
    active.current = null;
    setPreview(NO_PREVIEW);
    latest.current.measure();
  }, []);

  const cancel = useCallback(() => {
    if (!active.current) return false;
    active.current.cancel();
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
          target.setPointerCapture?.(down.pointerId);
        }
        setPreview(gesture.move(at(e), e));
        latest.current.measure();
      };
      const up = (event: Event) => {
        const e = event as PointerEvent;
        if (gesture) gesture.end(at(e), e);
        else click?.();
        finish();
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
    [cancel, finish],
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
    (e: React.PointerEvent, kind: Handle | "rotate", id: string, capture: Element) => {
      const env = latest.current.env();
      if (!env || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const start = pointOf(e);
      follow(capture, e.nativeEvent, () =>
        kind === "rotate" ? rotateGesture(env, id, start) : resizeGesture(env, id, kind, start),
      );
      capture.setPointerCapture?.(e.pointerId);
    },
    [follow, pointOf],
  );

  const pickImage = useCallback(
    async (place: Placement) => {
      const file = await getPlatform().files.open(IMAGE_ACCEPT);
      if (file) latest.current.report(await insertImageFiles(store, [file], place));
      store.getState().setTool("select");
    },
    [store],
  );

  const dropFiles = useCallback(
    async (files: File[], point: Point | null) => {
      const env = latest.current.env();
      const images = files.filter((f) => !FONT_ACCEPT.some((ext) => f.name.endsWith(ext)));
      if (images.length === 0) return;
      let place: Placement = centrePlacement(store, "image");
      if (point && env) {
        const containerId = containerAt(env, point, ["image"]);
        const freeform = Boolean(viewArtboard(store.getState()));
        place = {
          containerId,
          at: point,
          ...(containerId && !freeform && { index: flowPlace(env, containerId, point).index }),
        };
      }
      latest.current.report(await insertImageFiles(store, images, place));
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
        const key = (event as KeyboardEvent).key;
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
        paste(store, parseClipboard(e.clipboardData?.getData("text/plain")) ?? readClipboard());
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
    [store, cancel, dropFiles],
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
        if (tool === "image") {
          const containerId = containerAt(env, point, ["image"]);
          const freeform = Boolean(viewArtboard(state));
          return void pickImage({
            containerId,
            at: point,
            ...(containerId && !freeform && { index: flowPlace(env, containerId, point).index }),
          });
        }
        if (tool !== "select" && tool !== "hand") {
          e.preventDefault();
          const gesture = drawGesture(env, tool, point);
          return follow(
            root,
            e,
            () => gesture,
            () => gesture.end(point, e),
          );
        }

        const id = idOf(e.target);
        const node = id ? doc.nodes[id] : undefined;
        const artboardBackground =
          Boolean(viewArtboard(state)) &&
          (!node || (node.type === "section" && node.parentId === viewRootId(state)));
        if (artboardBackground) {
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
            const ids = selectedTopLevel(store);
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
        const { doc, editComponent, select } = store.getState();
        const node = id ? doc.nodes[id] : undefined;
        if (!id || !node) return;
        e.preventDefault();
        if ((node.type === "vector" || node.type === "icon") && editorExtensions.vectorEditor) {
          if (node.props.assetId) store.getState().editVector(node.props.assetId);
          return;
        }
        if (node.type === "instance") {
          const inner = (e.target as Element).closest<HTMLElement>(
            "[data-rune-part], [data-rune-inner]",
          );
          const innerId =
            inner?.getAttribute("data-rune-part") ?? inner?.getAttribute("data-rune-inner") ?? "";
          const original = doc.nodes[innerId];
          const shown = original && applyOverride(original, node.props.overrides?.[innerId]);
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
        if (!editableText(node)) return;
        select(id);
        startEdit(nodeEl(e.target)!, node.type, (text) => {
          const current = store.getState().doc.nodes[id];
          const info = current && editableText(current);
          if (!info || text === info.value) return;
          run(
            store,
            [{ type: "node.updateProps", params: { nodeId: id, props: { [info.key]: text } } }],
            "Edit text",
            `text:${id}`,
          );
        });
      };
      const startEdit = (
        el: HTMLElement,
        type: Parameters<typeof beginInlineEdit>[0]["type"],
        onCommit: (text: string) => void,
      ) => {
        latest.current.setHover(null);
        editRef.current = beginInlineEdit({
          el,
          type,
          onCommit,
          onEnd() {
            editRef.current = null;
          },
        });
      };
      const onMove = (e: PointerEvent) => {
        if (!editRef.current && !active.current) latest.current.setHover(idOf(e.target));
      };
      const onOut = (e: MouseEvent) => {
        if (!e.relatedTarget) latest.current.setHover(null);
      };
      const onKey = (e: KeyboardEvent) => void handleEditorKey(store, e);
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
        const id = keyboard ? selection : idOf(e.target);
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
      const unbindKeys = keyHandlers([frame]);
      return () => {
        if (editRef.current && frame.querySelector("[data-rune-editing]"))
          editRef.current.end(false);
        unbindKeys();
        frame.removeEventListener("wheel", onWheel);
        for (const [type, fn, capture] of listeners) {
          frame.removeEventListener(type, fn as EventListener, capture);
        }
      };
    },
    [store, follow, pan, pickImage, keyHandlers, dropFiles],
  );

  return {
    preview,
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
