/** One thing in the Find panel: the thing itself, its name, and what can be done with it. */
import { MoreHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { MenuTrigger, Popover, Button as RacButton, Menu as RacMenu } from "react-aria-components";
import { MenuItem } from "../ui/primitives.tsx";

export interface Action {
  id: string;
  label: string;
  run: () => unknown;
}

export function Tile({
  name,
  picture,
  actions,
}: {
  name: string;
  picture: ReactNode;
  /** The first is what a press on the picture does; the rest are in the menu. */
  actions: Action[];
}) {
  const [first, ...rest] = actions;
  return (
    <li className="stock-tile">
      <button
        type="button"
        className="stock-picture"
        aria-label={`${first?.label} ${name}`}
        title={`${first?.label} ${name}`}
        onClick={() => void first?.run()}
      >
        {picture}
      </button>
      <div className="stock-name">
        <span>{name}</span>
        {rest.length > 0 ? (
          <MenuTrigger>
            <RacButton className="tree-more" aria-label={`Actions for ${name}`}>
              <MoreHorizontal size={14} aria-hidden />
            </RacButton>
            <Popover>
              <RacMenu
                className="menu"
                onAction={(key) => void rest.find((a) => a.id === key)?.run()}
              >
                {rest.map((a) => (
                  <MenuItem key={a.id} id={a.id}>
                    {a.label}
                  </MenuItem>
                ))}
              </RacMenu>
            </Popover>
          </MenuTrigger>
        ) : null}
      </div>
    </li>
  );
}
