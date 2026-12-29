/** Every keyboard shortcut in one place. Press ? to open it. Tools and commands can have other keys. */
import { useEffect, useRef, useState } from "react";
import { writtenKeys } from "../ui/keys.ts";
import { Button, Dialog } from "../ui/primitives.tsx";
import {
  chooseKeys,
  comboOf,
  commandWith,
  EDIT_KEYS,
  type KeyInfo,
  keysOf,
  ownKeys,
  refusedKeys,
  TOOL_KEYS,
  useOwnKeys,
} from "./own-keys.ts";

/** Keys and what they do, or a command whose keys can be changed. */
type Row = [string, string] | KeyInfo;
const GRID = EDIT_KEYS.filter((k) => k.id === "layoutGrid");

const GROUPS: [string, Row[]][] = [
  ["Tools", [...TOOL_KEYS, ["P", "Pen"], ["Double-click", "Keep the tool"]]],
  [
    "Edit",
    [
      ...EDIT_KEYS.filter((k) => k.id !== "layoutGrid"),
      ["Ctrl+K  Ctrl+/", "Commands"],
      ["Ctrl+S", "Save"],
      ["Ctrl+Shift+S", "Save a .rune copy"],
      ["Ctrl+F", "Find and replace"],
      ["Ctrl+Z", "Undo"],
      ["Ctrl+Shift+Z", "Redo"],
      ["Ctrl+C  X  V", "Copy, cut, paste"],
      ["Delete", "Delete"],
    ],
  ],
  [
    "Draw and drag",
    [
      ["Type a number", "Exact size, distance or angle"],
      ["Shift", "Square, one axis, 15°"],
      ["Alt", "From the centre, or copy"],
      ["Space", "Move while drawing"],
      ["Up  Down", "Sides, points, corners"],
      ["Ctrl", "No snapping"],
      ["Esc", "Cancel"],
    ],
  ],
  [
    "Select",
    [
      ["Enter", "Into, or edit text"],
      ["Shift+Enter  Esc", "Parent"],
      ["Tab  Shift+Tab", "Next, previous"],
      ["Ctrl+click", "Deepest element"],
      ["Ctrl+A", "All"],
      ["Arrows", "Nudge (Shift: 10)"],
    ],
  ],
  [
    "View",
    [
      ["Space+drag", "Pan"],
      ["Ctrl+wheel", "Zoom"],
      ["Ctrl+0", "Fit"],
      ["Ctrl+1", "100%"],
      ["Shift+1", "All frames"],
      ["Shift+2", "Selected frame"],
      ...GRID,
      ["Alt", "Measure distances"],
      ["N  Shift+N", "Next, previous frame"],
      ["Ctrl+\\", "Side panels"],
      ["?", "Shortcuts"],
    ],
  ],
];

/** The keys of one command: press them to choose others. */
function OwnKey({ info, on, onOn }: { info: KeyInfo; on: boolean; onOn: (on: boolean) => void }) {
  useOwnKeys();
  const [taken, setTaken] = useState<{ keys: string; by: string } | null>(null);
  const [refused, setRefused] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const keys = keysOf(info.id);
  useEffect(() => {
    if (!on) {
      setTaken(null);
      setRefused("");
    }
  }, [on]);
  const done = () => {
    onOn(false);
    button.current?.focus();
  };
  const choose = (next: string) => {
    chooseKeys(info.id, next);
    done();
  };

  const press = (e: React.KeyboardEvent) => {
    if (!on || e.key === "Tab") return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (e.key === "Escape") return done();
    if (e.key === "Delete" || e.key === "Backspace") return choose("");
    const next = comboOf(e.nativeEvent);
    if (!next) return;
    const why = refusedKeys(next);
    const other = commandWith(next, info.id);
    setRefused(why ? `${writtenKeys(next)}: ${why}` : "");
    setTaken(!why && other ? { keys: next, by: other.label } : null);
    if (!why && !other) choose(next);
  };

  return (
    <div>
      <dt>{info.label}</dt>
      <dd>
        <button
          ref={button}
          type="button"
          className="own-key"
          data-on={on || undefined}
          data-own={keys !== info.usual || undefined}
          aria-label={
            on ? `Press keys for ${info.label}` : `${info.label}: ${keys || "no keys"}. Change`
          }
          onClick={() => onOn(!on)}
          onKeyDown={press}
        >
          {on ? "Press keys" : writtenKeys(keys) || "None"}
        </button>
        {on ? (
          <div className="own-key-note" role="status">
            {taken ? (
              <>
                <p>
                  {writtenKeys(taken.keys)} belongs to “{taken.by}”, which would have no keys then.
                </p>
                <Button onPress={() => choose(taken.keys)}>Use it here</Button>
                <Button variant="ghost" onPress={done}>
                  Cancel
                </Button>
              </>
            ) : (
              <p>{refused || "Esc cancels, Delete leaves it without keys."}</p>
            )}
          </div>
        ) : null}
      </dd>
    </div>
  );
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const changed = Object.keys(useOwnKeys()).length > 0;
  const [on, setOn] = useState<string | null>(null);
  return (
    <Dialog title="Shortcuts" isOpen onOpenChange={(open) => !open && onClose()} wide>
      <div className="own-key-head">
        <p>Click the keys of a tool or command to change them. Kept on this device.</p>
        {changed ? (
          <Button
            variant="ghost"
            onPress={() => {
              setOn(null);
              ownKeys.setState({ keys: {} });
            }}
          >
            Usual keys
          </Button>
        ) : null}
      </div>
      <div className="shortcut-grid">
        {GROUPS.map(([title, rows]) => (
          <section key={title} aria-label={title}>
            <h3 className="panel-title">{title}</h3>
            <dl>
              {rows.map((row) =>
                Array.isArray(row) ? (
                  <div key={row[1]}>
                    <dt>{row[1]}</dt>
                    <dd>
                      <kbd>{writtenKeys(row[0])}</kbd>
                    </dd>
                  </div>
                ) : (
                  <OwnKey
                    key={row.id}
                    info={row}
                    on={on === row.id}
                    onOn={(next) => setOn(next ? row.id : null)}
                  />
                ),
              )}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
