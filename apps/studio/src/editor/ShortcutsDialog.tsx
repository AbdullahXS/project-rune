/** Every keyboard shortcut in one place. Press ? to open it. */
import { Dialog } from "../ui/primitives.tsx";
import { TOOLS } from "./canvas/tools.ts";

const GROUPS: [string, [string, string][]][] = [
  [
    "Tools",
    [
      ...TOOLS.map((t): [string, string] => [t.key.replace("+", " "), t.label]),
      ["P", "Pen"],
      ["Double-click", "Keep the tool"],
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
    "Edit",
    [
      ["Ctrl+K  Ctrl+/", "Commands"],
      ["Ctrl+Z", "Undo"],
      ["Ctrl+Shift+Z", "Redo"],
      ["Ctrl+C  X  V", "Copy, cut, paste"],
      ["Ctrl+Shift+V", "Paste in place"],
      ["Ctrl+D", "Duplicate, again"],
      ["Ctrl+Alt+C  V", "Copy, paste style"],
      ["Ctrl+G", "Group"],
      ["Ctrl+Shift+G", "Ungroup"],
      ["Shift+A", "Auto layout"],
      ["Shift+H  Shift+V", "Flip"],
      ["]  [", "To front, to back"],
      ["Ctrl+]  Ctrl+[", "Forward, backward"],
      ["Ctrl+Shift+H", "Hide"],
      ["Ctrl+Shift+L", "Lock"],
      ["Delete", "Delete"],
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
      ["Shift+G", "Layout grid"],
      ["Alt", "Measure distances"],
      ["N  Shift+N", "Next, previous frame"],
      ["Ctrl+\\", "Side panels"],
      ["?", "Shortcuts"],
    ],
  ],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Shortcuts" isOpen onOpenChange={(open) => !open && onClose()} wide>
      <div className="shortcut-grid">
        {GROUPS.map(([title, rows]) => (
          <section key={title} aria-label={title}>
            <h3 className="panel-title">{title}</h3>
            <dl>
              {rows.map(([keys, action]) => (
                <div key={keys}>
                  <dt>{action}</dt>
                  <dd>
                    <kbd>{keys}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
