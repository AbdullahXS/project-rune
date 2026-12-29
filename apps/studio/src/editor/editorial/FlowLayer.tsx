/** The ends of linked boxes: a sign where text does not fit, and the way to lead it on. */
import { compose } from "@rune/compiler";
import { flowOf, type RuneDocument } from "@rune/document";
import { ArrowRight, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { shownDoc } from "../../store/editor-store.ts";
import { elementRect, nodeElement } from "../canvas/dom.ts";
import { type Rect, rectFromPoints } from "../geometry/rect.ts";
import { pageOf } from "../quality/model.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { canLink, linkBox, linkNewBox, takes } from "./commands.ts";
import type { LayerProps } from "./EditorialLayer.tsx";
import { editorialState, useEditorial } from "./state.ts";
import { usePlace } from "./use-place.ts";

interface Port {
  id: string;
  rect: Rect;
  state: "open" | "linked" | "full";
  position: number;
}

/** Text of a single box with a fixed height that runs out of it at the bottom. */
const spills = (el: HTMLElement, doc: RuneDocument, id: string) => {
  const { height } = doc.nodes[id]?.style.base ?? {};
  return typeof height === "number" && el.scrollHeight > el.clientHeight + 2;
};

export function FlowLayer({ pageId, scale, frame }: LayerProps) {
  const store = useEditorStore();
  const doc = useEditor(shownDoc);
  const selected = useEditor((s) => s.selected);
  const linking = useEditorial((s) => s.linking);
  const ports =
    usePlace<Port[]>(
      frame,
      (frame) => {
        const { overset } = compose(doc);
        const own = selected.length === 1 ? selected[0]! : null;
        const flow = own ? flowOf(doc, own) : null;
        const ids = new Set<string>([
          ...[...overset].filter((id) => pageOf(doc, id) === pageId),
          ...(flow?.boxes ?? (own ? [own] : [])).filter((id) => pageOf(doc, id) === pageId),
        ]);
        return [...ids].flatMap((id): Port[] => {
          const el = nodeElement(frame, id);
          if (!el || !canLink(doc, id)) return [];
          const boxes = flowOf(doc, id)?.boxes;
          const position = boxes ? boxes.indexOf(id) + 1 : 0;
          const state =
            overset.has(id) || (!boxes && spills(el, doc, id))
              ? "full"
              : boxes && position < boxes.length
                ? "linked"
                : "open";
          return [{ id, rect: elementRect(el), state, position }];
        });
      },
      [doc, selected, pageId],
    ) ?? [];

  return (
    <div className="flow-layer" data-linking={linking ? "" : undefined}>
      {ports.map(({ id, rect, state, position }) => (
        <div
          key={id}
          className="flow-box"
          data-chained={position > 0 && selected.length === 1 ? "" : undefined}
          style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
        >
          {position > 0 && selected.length === 1 ? (
            <span className="flow-order" aria-hidden>
              {position}
            </span>
          ) : null}
          <button
            type="button"
            className="flow-port"
            data-state={state}
            aria-label={
              state === "full"
                ? "Text does not fit. Link to another box"
                : state === "linked"
                  ? "Go to the next box"
                  : "Link to another box"
            }
            title={state === "full" ? "Text does not fit" : undefined}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              if (state === "linked") {
                const next = flowOf(doc, id)?.boxes[position];
                const page = next && pageOf(doc, next);
                if (!next || !page) return;
                if (page !== store.getState().activePageId) store.getState().setActivePage(page);
                store.getState().select(next);
                return;
              }
              editorialState(store).setState({ linking: linking === id ? null : id });
            }}
          >
            {state === "linked" ? <ArrowRight aria-hidden /> : <Plus aria-hidden />}
          </button>
        </div>
      ))}
      {linking ? <Cover pageId={pageId} scale={scale} frame={frame} fromId={linking} /> : null}
    </div>
  );
}

/** Takes the next click: on a box that can go on with the text, or on an empty place for a new one. */
function Cover({
  pageId,
  scale,
  frame,
  fromId,
}: Pick<LayerProps, "pageId" | "scale" | "frame"> & { fromId: string }) {
  const store = useEditorStore();
  const [target, setTarget] = useState<{ id: string; rect: Rect } | null>(null);
  const [draft, setDraft] = useState<Rect | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const done = () => editorialState(store).setState({ linking: null });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      editorialState(store).setState({ linking: null });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [store]);
  const at = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };
  const under = (p: { x: number; y: number }) => {
    const { doc } = store.getState();
    for (const el of frame?.elementsFromPoint(p.x, p.y) ?? []) {
      const id = el.getAttribute("data-rune-id");
      if (id && takes(doc, fromId, id)) return { id, rect: elementRect(el) };
    }
    return null;
  };
  return (
    <div
      className="flow-cover"
      data-testid="flow-cover"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = at(e);
      }}
      onPointerMove={(e) => {
        const p = at(e);
        if (start.current) {
          const rect = rectFromPoints(start.current, p);
          setDraft(rect.w * scale > 6 && rect.h * scale > 6 ? rect : null);
        } else setTarget(under(p));
      }}
      onPointerCancel={() => {
        start.current = null;
        setDraft(null);
      }}
      onPointerUp={(e) => {
        if (!start.current) return;
        const p = start.current;
        start.current = null;
        const box = draft ? null : under(p);
        if (box) linkBox(store, fromId, box.id);
        else if (draft) linkNewBox(store, fromId, pageId, draft, { w: draft.w, h: draft.h });
        else linkNewBox(store, fromId, pageId, p);
        done();
      }}
    >
      {[draft, draft ? null : target?.rect].map((rect, i) =>
        rect ? (
          <div
            key={i === 0 ? "draft" : "target"}
            className="flow-target"
            style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
          />
        ) : null,
      )}
    </div>
  );
}
