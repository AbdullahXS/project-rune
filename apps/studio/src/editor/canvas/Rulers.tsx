import { Ruler } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { MenuTrigger, Popover, Button as RacButton, Menu as RacMenu } from "react-aria-components";
import { MenuItem } from "../../ui/primitives.tsx";

export type Axis = "x" | "y";

/** Page units between labels so they stay at least 50 screen pixels apart. */
export function rulerStep(scale: number): number {
  const steps = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
  return steps.find((s) => s * scale >= 50) ?? 10_000;
}

function Bar({
  axis,
  origin,
  scale,
  length,
  onDragGuide,
}: {
  axis: "horizontal" | "vertical";
  origin: number;
  scale: number;
  length: number;
  onDragGuide: (e: React.PointerEvent) => void;
}) {
  const step = rulerStep(scale);
  const from = Math.ceil(-origin / scale / step);
  const to = Math.floor((length - origin) / scale / step);
  const marks = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => (from + i) * step);
  return (
    <div
      className={`ruler ruler-${axis}`}
      data-testid={`ruler-${axis}`}
      onPointerDown={onDragGuide}
      aria-hidden
    >
      {marks.map((value) => (
        <span
          key={value}
          className="ruler-mark"
          style={
            axis === "horizontal"
              ? { left: origin + value * scale }
              : { top: origin + value * scale }
          }
        >
          {value}
        </span>
      ))}
    </div>
  );
}

export function Rulers({
  scroll,
  page,
  scale,
  onDragGuide,
  onAddGuide,
  onClearGuides,
}: {
  scroll: HTMLElement | null;
  page: HTMLElement | null;
  scale: number;
  /** A drag from the top ruler makes a horizontal guide (`y`), from the left a vertical one. */
  onDragGuide: (axis: Axis, e: React.PointerEvent) => void;
  onAddGuide: (axis: Axis) => void;
  onClearGuides: () => void;
}) {
  const [view, setView] = useState({ x: 0, y: 0, w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!scroll || !page) return;
    const update = () => {
      const s = scroll.getBoundingClientRect();
      const p = page.getBoundingClientRect();
      const next = { x: p.left - s.left, y: p.top - s.top, w: s.width, h: s.height };
      setView((prev) =>
        prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h
          ? prev
          : next,
      );
    };
    update();
    const ro = new ResizeObserver(() => requestAnimationFrame(update));
    ro.observe(scroll);
    ro.observe(page);
    scroll.addEventListener("scroll", update);
    return () => {
      ro.disconnect();
      scroll.removeEventListener("scroll", update);
    };
  });
  return (
    <>
      <Bar
        axis="horizontal"
        origin={view.x}
        scale={scale}
        length={view.w}
        onDragGuide={(e) => onDragGuide("y", e)}
      />
      <Bar
        axis="vertical"
        origin={view.y}
        scale={scale}
        length={view.h}
        onDragGuide={(e) => onDragGuide("x", e)}
      />
      <div className="ruler-corner">
        <MenuTrigger>
          <RacButton className="ruler-button" aria-label="Guides">
            <Ruler size={12} aria-hidden />
          </RacButton>
          <Popover placement="bottom start">
            <RacMenu
              className="menu"
              onAction={(key) => {
                if (key === "clear") onClearGuides();
                else onAddGuide(key as Axis);
              }}
            >
              <MenuItem id="x">Add vertical guide</MenuItem>
              <MenuItem id="y">Add horizontal guide</MenuItem>
              <MenuItem id="clear">Remove all guides</MenuItem>
            </RacMenu>
          </Popover>
        </MenuTrigger>
      </div>
    </>
  );
}
