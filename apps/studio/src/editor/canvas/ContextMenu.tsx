import { useRef } from "react";
import { MenuTrigger, Popover, Button as RacButton, Menu as RacMenu } from "react-aria-components";
import { MenuItem } from "../../ui/primitives.tsx";
import { nodeActions } from "../node-actions.ts";
import { useEditorStore } from "../store-context.tsx";

export function ContextMenu({
  at,
  onClose,
}: {
  /** Window coordinates, or null when closed. */
  at: { x: number; y: number } | null;
  onClose: () => void;
}) {
  const store = useEditorStore();
  const anchor = useRef<HTMLButtonElement>(null);
  if (!at) return null;
  const actions = nodeActions(store);
  return (
    <MenuTrigger isOpen onOpenChange={(open) => !open && onClose()}>
      <RacButton
        ref={anchor}
        className="menu-anchor"
        aria-label="Context menu"
        excludeFromTabOrder
        style={{ left: at.x, top: at.y }}
      />
      <Popover placement="bottom start" offset={2} triggerRef={anchor}>
        <RacMenu
          className="menu menu-scroll"
          autoFocus="first"
          onAction={(key) => {
            onClose();
            actions.find((a) => a.id === key)?.run();
          }}
          renderEmptyState={() => <p className="hint menu-empty">Nothing to do here.</p>}
        >
          {actions.map((a) => (
            <MenuItem key={a.id} id={a.id} icon={a.icon} {...(a.hint ? { hint: a.hint } : {})}>
              {a.label}
            </MenuItem>
          ))}
        </RacMenu>
      </Popover>
    </MenuTrigger>
  );
}
