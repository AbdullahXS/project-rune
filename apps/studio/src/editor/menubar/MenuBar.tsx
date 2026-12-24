/** The menu bar: every command by name. Opens on press; the pointer then moves between menus. */
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Popover } from "react-aria-components";
import { Wordmark } from "../../ui/Brand.tsx";
import { useEditorStore } from "../store-context.tsx";
import { OpenMenu } from "./MenuItems.tsx";
import { type Command, MENUS, type MenuHost, type MenuId } from "./menus.ts";

export function MenuBar({ host }: { host: MenuHost }) {
  const store = useEditorStore();
  const [open, setOpen] = useState<{ id: MenuId; keys: boolean } | null>(null);
  /** The one that Tab reaches. */
  const [stop, setStop] = useState<MenuId>("rune");
  const triggers = useRef(new Map<MenuId, HTMLButtonElement>());
  const trigger = useRef<HTMLButtonElement | null>(null);
  /** What had the focus before the bar was used. */
  const before = useRef<HTMLElement | null>(null);

  const show = (id: MenuId, keys: boolean) => {
    if (!open) {
      const el = document.activeElement as HTMLElement | null;
      before.current = el && !el.closest("[role='menubar']") && el !== document.body ? el : null;
    }
    trigger.current = triggers.current.get(id) ?? null;
    setStop(id);
    setOpen({ id, keys });
  };
  const close = (ran = false) => {
    if (!open) return;
    const { keys } = open;
    setOpen(null);
    // After the menu let go of the focus. It goes back to the work, or to the bar on Escape, so
    // that the arrow keys move the selection again and not the bar.
    requestAnimationFrame(() => {
      if (keys && !ran) trigger.current?.focus();
      else if (before.current?.isConnected) before.current.focus({ preventScroll: true });
      else (document.activeElement as HTMLElement | null)?.blur();
    });
  };
  const run = (command: Command) => {
    close(true);
    // Once the focus is back, so that a dialog can return it there.
    setTimeout(() => command.run(), 32);
  };
  const step = (from: MenuId, by: number) => {
    const at = MENUS.findIndex((m) => m.id === from);
    const next = MENUS[(at + by + MENUS.length) % MENUS.length]?.id ?? from;
    if (open) return show(next, true);
    setStop(next);
    triggers.current.get(next)?.focus();
  };

  // A menu left open is closed when the window is folded or left.
  useEffect(() => {
    if (!open) return;
    const leave = () => setOpen(null);
    window.addEventListener("resize", leave);
    window.addEventListener("blur", leave);
    return () => {
      window.removeEventListener("resize", leave);
      window.removeEventListener("blur", leave);
    };
  }, [open]);

  const onKeyDown = (e: KeyboardEvent, id: MenuId) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if (e.key === "ArrowLeft") step(id, -1);
    else if (e.key === "ArrowRight") step(id, 1);
    else if (open) return;
    else if (["ArrowDown", "Enter", " "].includes(e.key)) show(id, true);
    else if (e.key === "Home") step("rune", 0);
    else if (e.key === "End") step("help", 0);
    else if (e.key === "Escape") triggers.current.get(id)?.blur();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="menubar">
      {open ? <div className="mb-shade" onPointerDown={() => close()} aria-hidden /> : null}
      <div role="menubar" aria-label="Menu bar" className="mb-row">
        {MENUS.map(({ id, label }) => (
          <button
            key={id}
            ref={(el) => {
              if (el) triggers.current.set(id, el);
              else triggers.current.delete(id);
            }}
            type="button"
            role="menuitem"
            className="mb-item"
            aria-haspopup="menu"
            aria-expanded={open?.id === id}
            aria-label={label}
            tabIndex={stop === id ? 0 : -1}
            data-open={open?.id === id ? "" : undefined}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              // The focus stays where the work is until the menu takes it.
              e.preventDefault();
              if (open?.id === id) close();
              else show(id, false);
            }}
            // Assistive technology clicks without a pointer.
            onClick={(e) => {
              if (e.detail === 0 && open?.id !== id) show(id, true);
            }}
            onPointerEnter={() => {
              if (open && open.id !== id) show(id, false);
            }}
            onKeyDown={(e) => onKeyDown(e, id)}
          >
            {id === "rune" ? <Wordmark height={13} /> : label}
          </button>
        ))}
      </div>
      {open ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys of the open menu come through here
        <div style={{ display: "contents" }} onKeyDown={(e) => onKeyDown(e, open.id)}>
          <Popover
            key={open.id}
            triggerRef={trigger}
            isOpen
            isNonModal
            onOpenChange={(next) => !next && close()}
            placement="bottom start"
            offset={3}
          >
            <OpenMenu
              id={open.id}
              store={store}
              host={host}
              run={run}
              onClose={() => close()}
              autoFocus={open.keys ? "first" : true}
            />
          </Popover>
        </div>
      ) : null}
    </div>
  );
}
