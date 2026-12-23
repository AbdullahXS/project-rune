import { ChevronRight } from "lucide-react";
import { Fragment, useRef } from "react";
import {
  MenuTrigger,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
  MenuItem as RacMenuItem,
  Separator,
  SubmenuTrigger,
} from "react-aria-components";
import { MenuItem } from "../../ui/primitives.tsx";
import { type NodeAction, nodeActions } from "../node-actions.ts";
import { useEditorStore } from "../store-context.tsx";

const item = (a: NodeAction) => (
  <MenuItem key={a.id} id={a.id} icon={a.icon} {...(a.hint ? { hint: a.hint } : {})}>
    {a.label}
  </MenuItem>
);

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
  const act = (key: string | number) => {
    onClose();
    actions.find((a) => a.id === key)?.run();
  };
  const sections = [...new Set(actions.map((a) => a.section))].map((id) => ({
    id,
    items: actions.filter((a) => a.section === id),
  }));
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
          className="menu menu-scroll context-menu"
          autoFocus="first"
          onAction={act}
          renderEmptyState={() => <p className="hint menu-empty">Nothing to do here.</p>}
        >
          {sections.map(({ id, items }, n) => (
            <Fragment key={id}>
              {n > 0 ? <Separator className="menu-line" /> : null}
              {items.map((a, i) => {
                if (!a.under) return item(a);
                // A submenu stands where its first action would.
                if (items.findIndex((b) => b.under === a.under) !== i) return null;
                return (
                  <SubmenuTrigger key={a.under}>
                    <RacMenuItem className="menu-item" id={a.under} textValue={a.under}>
                      <a.icon size={15} strokeWidth={1.5} aria-hidden />
                      <span>{a.under}</span>
                      <ChevronRight size={12} aria-hidden className="menu-more" />
                    </RacMenuItem>
                    <Popover placement="right top" offset={-2}>
                      <RacMenu className="menu" aria-label={a.under} onAction={act}>
                        {items.filter((b) => b.under === a.under).map(item)}
                      </RacMenu>
                    </Popover>
                  </SubmenuTrigger>
                );
              })}
            </Fragment>
          ))}
        </RacMenu>
      </Popover>
    </MenuTrigger>
  );
}
