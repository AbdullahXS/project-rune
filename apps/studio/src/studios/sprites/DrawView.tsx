/**
 * One frame to draw on. The neighbours lie on a canvas of their own underneath, so that a stroke
 * only touches the frame itself. With the keys: arrows move the cell, Space draws there.
 */
import {
  blank,
  CLEAR,
  type Colour,
  colourAt,
  copyOf,
  draw,
  type Frame,
  fill,
  onion,
  type Pixels,
  toHex,
} from "@rune/sprites";
import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import type { Skin } from "./FrameView.tsx";
import { paintOn, useZoom } from "./view.ts";

export type DrawTool = "pencil" | "eraser" | "fill" | "pick";
export interface Drawing {
  tool: DrawTool;
  colour: Colour;
  size: number;
  mirror: boolean;
}
type Cell = readonly [number, number];

export function DrawView({
  frames,
  index,
  skin,
  grid,
  drawing,
  onDraw,
  onPick,
  label,
}: {
  frames: readonly Frame[];
  index: number;
  skin: Skin | null;
  grid: boolean;
  drawing: Drawing;
  onDraw: (pixels: Pixels) => void;
  onPick: (colour: Colour) => void;
  label: string;
}) {
  const frame = frames[index]?.pixels ?? blank(1, 1);
  const { host, zoom } = useZoom(frame);
  const top = useRef<HTMLCanvasElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  /** The frame as the stroke under way leaves it, and where the hand was last. */
  const stroke = useRef<{ pixels: Pixels; at: Cell } | null>(null);
  const [cell, setCell] = useState<Cell>([
    Math.floor(frame.width / 2),
    Math.floor(frame.height / 2),
  ]);
  const [keys, setKeys] = useState(false);

  const skins = useMemo(() => {
    if (!skin) return null;
    const near = (count: number, step: 1 | -1) =>
      Array.from({ length: count }, (_, k) => frames[index + step * (k + 1)]?.pixels).filter(
        (p) => !!p,
      );
    return onion(blank(frame.width, frame.height), near(skin.before, -1), near(skin.after, 1));
  }, [frames, index, skin, frame]);
  useEffect(() => paintOn(top.current, frame), [frame]);
  useEffect(() => paintOn(under.current, skins ?? blank(1, 1)), [skins]);

  const cellOf = (e: PointerEvent): Cell => {
    const box = (top.current as HTMLCanvasElement).getBoundingClientRect();
    return [
      Math.floor(((e.clientX - box.x) / box.width) * frame.width),
      Math.floor(((e.clientY - box.y) / box.height) * frame.height),
    ];
  };
  const inside = ([x, y]: Cell) => x >= 0 && y >= 0 && x < frame.width && y < frame.height;

  /** Returns whether a stroke goes on from here. */
  const begin = (at: Cell, tool: DrawTool): boolean => {
    if (tool === "pick") {
      const found = colourAt(frame, ...at);
      if (found?.[3]) onPick(found);
      return false;
    }
    if (tool === "fill") {
      if (!inside(at)) return false;
      const next = copyOf(frame);
      fill(next, ...at, drawing.colour);
      onDraw(next);
      return false;
    }
    stroke.current = { pixels: copyOf(frame), at };
    go(at, tool);
    return true;
  };
  const go = (to: Cell, tool = drawing.tool) => {
    const now = stroke.current;
    if (!now) return;
    draw(now.pixels, now.at, to, {
      colour: tool === "eraser" ? CLEAR : drawing.colour,
      size: drawing.size,
      mirror: drawing.mirror,
    });
    now.at = to;
    paintOn(top.current, now.pixels);
  };
  const end = (keep: boolean) => {
    const now = stroke.current;
    stroke.current = null;
    if (!now) return;
    if (keep) onDraw(now.pixels);
    else paintOn(top.current, frame);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
    if (step) {
      const by = e.shiftKey ? 8 : 1;
      const clamp = (v: number, n: number) => Math.max(0, Math.min(n - 1, v));
      setCell([
        clamp(cell[0] + (step[0] as number) * by, frame.width),
        clamp(cell[1] + (step[1] as number) * by, frame.height),
      ]);
      setKeys(true);
    } else if (e.key === " " || e.key === "Enter") {
      if (begin(cell, drawing.tool)) end(true);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const here = colourAt(frame, ...cell);
  const size = drawing.tool === "pencil" || drawing.tool === "eraser" ? drawing.size : 1;
  const back = Math.floor((size - 1) / 2);

  return (
    <div className="sp-room" ref={host}>
      <div
        className="sp-frame sp-draw"
        data-grid={(grid && zoom >= 4) || undefined}
        style={{
          width: frame.width * zoom,
          height: frame.height * zoom,
          ["--px" as string]: `${zoom}px`,
        }}
      >
        <canvas ref={under} aria-hidden />
        <div
          className="sp-pad"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: arrows and Space draw here
          tabIndex={0}
          role="application"
          aria-label={`${label}. Arrow keys move, Space draws.`}
          onKeyDown={onKeyDown}
          onBlur={() => setKeys(false)}
          onPointerDown={(e) => {
            if (e.button > 2 || !e.isPrimary) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setKeys(false);
            // The right button and Alt do the other thing, as in every pixel editor.
            const tool = e.altKey ? "pick" : e.button === 2 ? "eraser" : drawing.tool;
            const at = cellOf(e);
            setCell(inside(at) ? at : cell);
            begin(at, tool);
          }}
          onPointerMove={(e) => {
            if (!stroke.current) return;
            const tool = e.buttons & 2 ? "eraser" : drawing.tool;
            // The mouse reports less often than it moves; the places between are drawn too.
            const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
            for (const one of all.length > 0 ? all : [e.nativeEvent]) {
              go(cellOf(one as unknown as PointerEvent), tool);
            }
          }}
          onPointerUp={() => end(true)}
          onPointerCancel={() => end(false)}
          onContextMenu={(e) => e.preventDefault()}
        >
          <canvas ref={top} aria-hidden />
        </div>
        {keys ? (
          <span
            className="sp-cell"
            aria-hidden
            style={{
              left: (cell[0] - back) * zoom,
              top: (cell[1] - back) * zoom,
              width: size * zoom,
              height: size * zoom,
            }}
          />
        ) : null}
      </div>
      <span className="sr-only" role="status">
        {keys
          ? `Column ${cell[0] + 1}, row ${cell[1] + 1}, ${here?.[3] ? toHex(here) : "clear"}`
          : ""}
      </span>
    </div>
  );
}
