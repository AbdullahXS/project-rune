/** Prototype mode: an arrow from every linking element to its frame, and a handle to make one. */
import { useLayoutEffect, useState } from "react";
import { run } from "../commands.ts";
import { frameAt } from "../frames/layout.ts";
import { hrefForPage, pageLinks } from "../frames/links.ts";
import type { Point, Rect } from "../geometry/rect.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { elementRect, nodeElement } from "./dom.ts";
import type { FrameHandle } from "./FrameView.tsx";
import { drag } from "./pointer.ts";

/** A curve that leaves and arrives horizontally. */
function curve(from: Point, to: Point): string {
  const bend = Math.max(48, Math.abs(to.x - from.x) / 2);
  return `M${from.x} ${from.y}C${from.x + bend} ${from.y} ${to.x - bend} ${to.y} ${to.x} ${to.y}`;
}

export function Connectors({
  frames,
  origin,
  handles,
  version,
  scale,
  toWorld,
}: {
  frames: ReadonlyMap<string, Rect>;
  origin: Point;
  handles: ReadonlyMap<string, FrameHandle>;
  /** Changes when a frame document appears or goes. */
  version: number;
  scale: number;
  toWorld: (client: Point) => Point;
}) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const pageId = useEditor((s) => s.activePageId);
  const [ends, setEnds] = useState<Record<string, Point>>({});
  const [draft, setDraft] = useState<Point | null>(null);
  const links = pageLinks(doc);
  const chosen = selection ? doc.nodes[selection] : undefined;
  const source = chosen?.type === "button" || chosen?.type === "link" ? chosen : undefined;

  // The right-middle of each element, in canvas coordinates.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measure again when content moves
  useLayoutEffect(() => {
    const measure = () => {
      const next: Record<string, Point> = {};
      const want = links.map((l) => [l.nodeId, l.from] as const);
      if (source) want.push([source.id, pageId]);
      for (const [nodeId, from] of want) {
        const frame = frames.get(from);
        const el = handles.get(from) && nodeElement(handles.get(from)!.doc, nodeId);
        if (!frame || !el) continue;
        const r = elementRect(el);
        next[nodeId] = { x: frame.x + r.x + r.w, y: frame.y + r.y + r.h / 2 };
      }
      setEnds(next);
    };
    measure();
    // Frames lay out a moment after their documents change.
    const later = setTimeout(measure, 100);
    return () => clearTimeout(later);
  }, [doc, selection, version, frames.size, JSON.stringify([...frames.values()])]);

  const at = (p: Point) => ({ x: p.x - origin.x, y: p.y - origin.y });
  const start = source ? ends[source.id] : undefined;

  const connect = (e: React.PointerEvent) => {
    if (e.button !== 0 || !source) return;
    e.stopPropagation();
    let point: Point | null = null;
    const grabbed = { x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY };
    drag(e, {
      move(dx, dy) {
        point = toWorld({ x: grabbed.x + dx, y: grabbed.y + dy });
        setDraft(point);
      },
      end() {
        setDraft(null);
        const to = point && frameAt(frames, point);
        if (!to || to === pageId) return;
        run(
          store,
          [
            {
              type: "node.updateProps",
              params: { nodeId: source.id, props: { href: hrefForPage(doc, to) } },
            },
          ],
          "Link to frame",
        );
      },
      cancel: () => setDraft(null),
    });
  };

  return (
    <svg className="connectors" aria-hidden>
      <defs>
        <marker
          id="connector-head"
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="7"
          markerHeight="7"
          orient="auto"
        >
          <path d="M0 0L8 4L0 8z" />
        </marker>
      </defs>
      {links.map((l) => {
        const from = ends[l.nodeId];
        const to = frames.get(l.to);
        if (!from || !to) return null;
        return (
          <path
            key={l.nodeId}
            className="connector"
            data-testid="connector"
            d={curve(at(from), at({ x: to.x, y: to.y + Math.min(24, to.h / 2) }))}
            markerEnd="url(#connector-head)"
          />
        );
      })}
      {draft && start ? <path className="connector" d={curve(at(start), at(draft))} /> : null}
      {start ? (
        <circle
          className="connector-handle"
          data-testid="connector-handle"
          cx={at(start).x}
          cy={at(start).y}
          r={7 / scale}
          onPointerDown={connect}
        />
      ) : null}
    </svg>
  );
}
