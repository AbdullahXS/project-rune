import { useState } from "react";

/** The name above a frame: drag to move, double-click to rename. Stays one size on screen. */
export function FrameTitle({
  name,
  size,
  selected,
  onPointerDown,
  onSelect,
  onRename,
  onZoom,
  onMenu,
}: {
  name: string;
  size: string | null;
  selected: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  onSelect: () => void;
  onRename: (name: string) => void;
  onZoom: () => void;
  /** The frame's menu, at these window coordinates. */
  onMenu: (at: { x: number; y: number }) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <input
        className="frame-title frame-title-input"
        aria-label={`Rename frame ${name}`}
        defaultValue={name}
        // biome-ignore lint/a11y/noAutofocus: opened by an explicit rename
        autoFocus
        onFocus={(e) => e.target.select()}
        onBlur={(e) => {
          onRename(e.target.value);
          setEditing(false);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setEditing(false);
        }}
      />
    );
  }
  return (
    <button
      type="button"
      className="frame-title"
      data-canvas=""
      aria-label={`Frame ${name}`}
      aria-pressed={selected}
      aria-keyshortcuts="F2 Enter"
      onPointerDown={onPointerDown}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect();
        const box = e.currentTarget.getBoundingClientRect();
        onMenu({ x: e.clientX || box.left, y: e.clientY || box.bottom });
      }}
      onClick={(e) => {
        // Pointer presses already selected; this is the keyboard route.
        if (e.detail === 0) onSelect();
      }}
      onDoubleClick={() => setEditing(true)}
      onKeyDown={(e) => {
        if (e.key === "F2") setEditing(true);
        else if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          onSelect();
          onZoom();
        }
      }}
    >
      {name}
      {size ? <span className="frame-size">{size}</span> : null}
    </button>
  );
}
