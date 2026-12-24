/** The menu bar of a narrow window: the same menus behind one button. */
import { Ellipsis } from "lucide-react";
import { MenuTrigger, Popover, Button as RacButton } from "react-aria-components";
import type { EditorStore } from "../../store/editor-store.ts";
import { useEditorStore } from "../store-context.tsx";
import { MenuList } from "./MenuItems.tsx";
import { MENUS, type MenuHost, menuSections, type Section } from "./menus.ts";

export function MoreMenu({ host }: { host: MenuHost }) {
  const store = useEditorStore();
  return (
    <MenuTrigger>
      <RacButton className="btn btn-icon" aria-label="More">
        <Ellipsis size={18} strokeWidth={1.5} aria-hidden />
      </RacButton>
      <Popover placement="bottom end" offset={4}>
        <Menus store={store} host={host} />
      </Popover>
    </MenuTrigger>
  );
}

function Menus({ store, host }: { store: EditorStore; host: MenuHost }) {
  const sections: Section[] = [
    MENUS.filter((m) => m.id !== "rune").map((m) => ({
      ...m,
      items: menuSections(m.id, store, host)
        .flat()
        // One level is enough here: what has a submenu shows its entries in place.
        .flatMap((e) => ("items" in e ? e.items : [e])),
    })),
    ...menuSections("rune", store, host),
  ];
  return <MenuList label="More" sections={sections} run={(c) => setTimeout(c.run, 32)} />;
}
