import { EFFECTS, type EffectType } from "@rune/document";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import {
  DialogTrigger,
  Header,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Popover,
  Button as RacButton,
  Dialog as RacDialog,
} from "react-aria-components";
import { effectGroups } from "../effect-options.ts";

/** Add effect: every effect by group, with a search. */
export function EffectPicker({
  onPick,
  disabled,
}: {
  onPick: (type: EffectType) => void;
  disabled: boolean;
}) {
  const [search, setSearch] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const groups = effectGroups(search);
  return (
    <DialogTrigger onOpenChange={() => setSearch("")}>
      <RacButton className="btn btn-icon btn-small" aria-label="Add effect" isDisabled={disabled}>
        <Plus size={14} aria-hidden />
      </RacButton>
      <Popover className="pop comp-popover comp-effects" placement="bottom end" offset={4}>
        <RacDialog aria-label="Effects" className="comp-effects-body">
          {({ close }) => (
            <>
              <input
                className="input"
                type="search"
                aria-label="Search effects"
                placeholder="Search"
                // biome-ignore lint/a11y/noAutofocus: opening the picker is asking to search it
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  const first = groups[0]?.types[0];
                  if (e.key === "Enter" && first) {
                    onPick(first);
                    close();
                  }
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    list.current?.querySelector<HTMLElement>('[role="option"]')?.focus();
                  }
                }}
              />
              <ListBox
                ref={list}
                aria-label="Effects"
                className="comp-effect-list"
                onAction={(key) => {
                  onPick(key as EffectType);
                  close();
                }}
              >
                {groups.map(({ group, types }) => (
                  <ListBoxSection key={group} id={group}>
                    <Header>{group}</Header>
                    {types.map((type) => (
                      <ListBoxItem key={type} id={type} className="comp-effect">
                        {EFFECTS[type].label}
                      </ListBoxItem>
                    ))}
                  </ListBoxSection>
                ))}
              </ListBox>
            </>
          )}
        </RacDialog>
      </Popover>
    </DialogTrigger>
  );
}
