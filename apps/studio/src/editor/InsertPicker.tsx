/** The Insert button and its picker. The library itself is loaded the first time it opens. */
import { LayoutTemplate, Plus } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { DialogTrigger, Popover, Dialog as RacDialog } from "react-aria-components";
import { useEngineSettings } from "../engine/settings.ts";
import { Button } from "../ui/primitives.tsx";
import { openDesignDialog } from "./generate/state.ts";

const InsertPanel = lazy(() => import("./InsertPanel.tsx"));

export function InsertPicker() {
  const [open, setOpen] = useState(false);
  const designing = !useEngineSettings().off.includes("generate");
  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Button variant="ghost">
        <Plus size={15} aria-hidden /> Insert
      </Button>
      <Popover placement="bottom start" offset={4} className="insert-popover">
        <RacDialog aria-label="Insert" className="insert-dialog">
          {designing ? (
            <Button
              variant="ghost"
              className="insert-design"
              onPress={() => {
                setOpen(false);
                openDesignDialog({ kind: "new" });
              }}
            >
              <LayoutTemplate size={15} aria-hidden /> Design from your words…
            </Button>
          ) : null}
          <Suspense fallback={<p className="insert-empty">Loading…</p>}>
            <InsertPanel onDone={() => setOpen(false)} />
          </Suspense>
        </RacDialog>
      </Popover>
    </DialogTrigger>
  );
}
