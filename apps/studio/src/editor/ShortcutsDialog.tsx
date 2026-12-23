/** Every keyboard shortcut in one place. Press ? to open it. */
import { Dialog } from "../ui/primitives.tsx";

const GROUPS: [string, [string, string][]][] = [
  [
    "Tools",
    [
      ["V", "Select"],
      ["H", "Hand"],
      ["F", "Frame"],
      ["T", "Text"],
      ["R  O  L", "Rectangle, ellipse, line"],
      ["P", "Pen"],
      ["I", "Image"],
      ["B  D", "Button, divider"],
    ],
  ],
  [
    "Edit",
    [
      ["Ctrl+Z", "Undo"],
      ["Ctrl+Shift+Z", "Redo"],
      ["Ctrl+C  X  V", "Copy, cut, paste"],
      ["Ctrl+D", "Duplicate"],
      ["Ctrl+Alt+C  V", "Copy, paste style"],
      ["Ctrl+G", "Group"],
      ["Ctrl+Shift+G", "Ungroup"],
      ["Delete", "Delete"],
      ["Arrows", "Nudge (Shift: 10)"],
      ["Esc", "Select parent"],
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
