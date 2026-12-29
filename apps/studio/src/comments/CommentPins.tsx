/** On the canvas: which elements somebody has something to say about. */
import { MessageCircle } from "lucide-react";
import type { Rect } from "../editor/geometry/rect.ts";
import { useEditorStore } from "../editor/store-context.tsx";
import { type Pin, showThread } from "./talk.ts";
import "./pins.css";

export interface PinBox extends Pin {
  box: Rect;
}

export function CommentPins({ pins, scale }: { pins: readonly PinBox[]; scale: number }) {
  const store = useEditorStore();
  if (pins.length === 0) return null;
  return (
    <div className="cm-pins" style={{ "--inv": 1 / scale } as React.CSSProperties}>
      {pins.map((p) => (
        <button
          key={p.nodeId}
          type="button"
          data-testid="comment-pin"
          aria-label={p.count === 1 ? "1 comment" : `${p.count} comments`}
          style={{ left: p.box.x, top: p.box.y }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            store.getState().select(p.nodeId);
            showThread(store, p.threadId);
          }}
        >
          <MessageCircle size={14} strokeWidth={2} aria-hidden />
          {p.count > 1 ? p.count : null}
        </button>
      ))}
    </div>
  );
}
