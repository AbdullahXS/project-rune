/** Draws the sections of one menu: checks on the left, keys on the right, submenus beside it. */
import { Check } from "lucide-react";
import { Fragment, useState } from "react";
import {
  MenuSection,
  Popover,
  Menu as RacMenu,
  Separator,
  SubmenuTrigger,
} from "react-aria-components";
import type { EditorStore } from "../../store/editor-store.ts";
import { MenuItem } from "../../ui/primitives.tsx";
import {
  type Command,
  type Entry,
  isSubmenu,
  MENUS,
  type MenuHost,
  type MenuId,
  menuSections,
  type Section,
} from "./menus.ts";

const checkable = (entry: Entry) => !isSubmenu(entry) && entry.checked !== undefined;

/** Checked entries are a group of their own; the order stays as it is. */
function runsOf(section: Section): Section[] {
  const runs: Section[] = [];
  for (const entry of section) {
    const last = runs.at(-1);
    if (last?.[0] && checkable(last[0]) === checkable(entry)) last.push(entry);
    else runs.push([entry]);
  }
  return runs;
}

function Item({ entry, gutter, run }: { entry: Entry; gutter: boolean; run(c: Command): void }) {
  // Kept empty beside entries without a check, so that all names start on one line.
  const mark = gutter ? { icon: Check } : {};
  if (isSubmenu(entry)) {
    return (
      <SubmenuTrigger delay={120}>
        <MenuItem id={entry.id} isDisabled={entry.items.length === 0} {...mark}>
          {entry.label}
        </MenuItem>
        <Popover offset={2} crossOffset={-6}>
          <MenuList label={entry.label} sections={[entry.items]} run={run} />
        </Popover>
      </SubmenuTrigger>
    );
  }
  return (
    <MenuItem
      id={entry.id}
      isDisabled={Boolean(entry.disabled)}
      onAction={() => run(entry)}
      {...mark}
      {...(entry.hint && { hint: entry.hint })}
    >
      {entry.label}
    </MenuItem>
  );
}

export function MenuList({
  label,
  sections,
  run,
  onClose,
  autoFocus,
}: {
  label: string;
  sections: Section[];
  run(command: Command): void;
  onClose?: () => void;
  autoFocus?: boolean | "first";
}) {
  const filled = sections.filter((s) => s.length > 0);
  const gutter = filled.some((s) => s.some(checkable));
  return (
    <RacMenu
      className={gutter ? "menu mb-menu mb-checks" : "menu mb-menu"}
      aria-label={label}
      {...(onClose && { onClose })}
      {...(autoFocus && { autoFocus })}
    >
      {filled.map((section, i) => {
        const items = (list: Section) =>
          list.map((e) => <Item key={e.id} entry={e} gutter={gutter} run={run} />);
        return (
          <Fragment key={section[0]?.id}>
            {i > 0 ? <Separator className="menu-line" /> : null}
            {runsOf(section).map((entries) => {
              const checks = entries.filter(checkable) as Command[];
              if (checks.length === 0) return items(entries);
              return (
                <MenuSection
                  key={checks[0]?.id}
                  aria-label={checks.map((c) => c.label).join(", ")}
                  selectionMode="multiple"
                  selectedKeys={checks.filter((c) => c.checked).map((c) => c.id)}
                >
                  {items(checks)}
                </MenuSection>
              );
            })}
          </Fragment>
        );
      })}
    </RacMenu>
  );
}

/** One menu of the bar, as it is at the moment it opens. */
export function OpenMenu({
  id,
  store,
  host,
  ...rest
}: {
  id: MenuId;
  store: EditorStore;
  host: MenuHost;
  run(command: Command): void;
  onClose(): void;
  autoFocus: boolean | "first";
}) {
  const [sections] = useState(() => menuSections(id, store, host));
  return (
    <MenuList label={MENUS.find((m) => m.id === id)?.label ?? ""} sections={sections} {...rest} />
  );
}
