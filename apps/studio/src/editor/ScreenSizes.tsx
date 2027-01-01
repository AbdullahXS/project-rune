/** Up to which width a page takes its tablet and its mobile design. */
import { useState } from "react";
import { Button, Dialog } from "../ui/primitives.tsx";
import { run } from "./commands.ts";
import { useEditor, useEditorStore } from "./store-context.tsx";

/** Desktop pages are shown and judged from 1280 px, so tablets end below that. */
const LIMITS = { tablet: [600, 1200], mobile: [320, 900] } as const;
const SCREENS = [
  ["tablet", "Tablet, up to (px)"],
  ["mobile", "Mobile, up to (px)"],
] as const;

export default function ScreenSizes({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const breakpoints = useEditor((s) => s.doc.settings.breakpoints);
  const [typed, setTyped] = useState({
    tablet: String(breakpoints.tablet),
    mobile: String(breakpoints.mobile),
  });
  const next = { tablet: Number(typed.tablet), mobile: Number(typed.mobile) };
  const outside = SCREENS.map(([id]) => id).find((id) => {
    const [least, most] = LIMITS[id];
    return !Number.isInteger(next[id]) || next[id] < least || next[id] > most;
  });
  const problem = outside
    ? `${outside === "tablet" ? "Tablet" : "Mobile"}: ${LIMITS[outside].join(" to ")} px.`
    : next.mobile >= next.tablet
      ? "Mobile must be narrower than tablet."
      : null;
  const save = () => {
    if (run(store, [{ type: "settings.update", params: { breakpoints: next } }], "Screen sizes")) {
      onClose();
    }
  };
  return (
    <Dialog title="Screen sizes" isOpen onOpenChange={(open) => !open && onClose()}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem) save();
        }}
      >
        {SCREENS.map(([id, label]) => (
          <label key={id} className="field">
            <span className="field-label">{label}</span>
            <input
              className="input"
              inputMode="numeric"
              value={typed[id]}
              aria-invalid={outside === id}
              onChange={(e) => setTyped((t) => ({ ...t, [id]: e.target.value }))}
            />
          </label>
        ))}
        {problem ? (
          <p className="field-error" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={Boolean(problem)}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
