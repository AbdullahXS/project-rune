/** A name is a heading. It turns into a field only for renaming: menu, F2 or double-click. */
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { listenKeys } from "../../second-window/window.ts";
import { isTypingTarget } from "../shortcuts.ts";
import "./controls.css";

const ASK = "rune:rename";
/** Opens the name in the inspector for typing, from a menu elsewhere. The menu keeps the focus
    until it is gone and then hands it to its button, so the field waits for that. */
export function startRename() {
  let left = 60;
  let clear = 0;
  const wait = () => {
    clear = document.querySelector('[role="menu"]') ? 0 : clear + 1;
    // The focus goes back a frame or two after the menu has left.
    if (clear < 4 && left-- > 0) requestAnimationFrame(wait);
    else window.dispatchEvent(new Event(ASK));
  };
  requestAnimationFrame(wait);
}

export function NameTitle({
  label,
  name,
  className = "",
  level: Title = "h2",
  action = false,
  limit = 120,
  onRename,
  style,
}: {
  /** What the field is called while the name is being typed. */
  label: string;
  name: string;
  className?: string;
  level?: "h2" | "h3" | "span";
  /** Shows "Rename" beside the name, where no menu offers it. */
  action?: boolean;
  limit?: number;
  onRename: (name: string) => void;
  style?: CSSProperties;
}) {
  const [editing, setEditing] = useState(false);
  const title = useRef<HTMLElement>(null);
  useEffect(() => {
    const start = () => setEditing(true);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "F2" || e.defaultPrevented || isTypingTarget(e.target)) return;
      // From anywhere else the layer list renames in its own place, when it is there.
      const here = title.current?.closest("aside")?.contains(e.target as Node);
      const at = (e.target as Node).ownerDocument ?? document;
      const free = e.target === at.body && !at.querySelector('[role="treegrid"]');
      if (!here && !free) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      start();
    };
    window.addEventListener(ASK, start);
    // Buttons keep their keys to themselves, so this listens on the way down.
    const unlisten = listenKeys(key, true);
    return () => {
      window.removeEventListener(ASK, start);
      unlisten();
    };
  }, []);
  if (editing) {
    return (
      <NameField
        label={label}
        name={name}
        limit={limit}
        className={className}
        onDone={(next) => {
          setEditing(false);
          if (next !== undefined && next !== name) onRename(next);
        }}
      />
    );
  }
  return (
    <>
      <Title
        ref={title as never}
        className={`nt ${className}`}
        title={name}
        style={style}
        onDoubleClick={() => setEditing(true)}
      >
        {name}
      </Title>
      {action ? (
        <RacButton className="ct-text-action" onPress={() => setEditing(true)}>
          Rename
        </RacButton>
      ) : null}
    </>
  );
}

function NameField({
  label,
  name,
  limit,
  className,
  onDone,
}: {
  label: string;
  name: string;
  limit: number;
  className: string;
  /** Without a name when it was given up. */
  onDone: (name?: string) => void;
}) {
  const [draft, setDraft] = useState(name);
  const field = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (keep: boolean) => {
    // Leaving the page takes the focus away as well.
    if (done.current) return;
    done.current = true;
    onDone(keep ? draft.trim() : undefined);
  };
  const leave = useRef(finish);
  leave.current = finish;
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
    // Taken at the window, because an open tooltip keeps Escape from everything below it.
    const key = (e: KeyboardEvent) => {
      if (e.target !== field.current || e.isComposing) return;
      if (e.key !== "Enter" && e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      leave.current(e.key === "Enter");
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  return (
    <input
      ref={field}
      className={`nt-input ${className}`}
      aria-label={label}
      value={draft}
      maxLength={limit}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => e.stopPropagation()}
    />
  );
}
