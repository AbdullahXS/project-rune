import { addFrame } from "@rune/engine/add-frame";
import { Shuffle } from "lucide-react";
import { useState } from "react";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { addedFrame } from "./apply.ts";
import { Cards } from "./Cards.tsx";
import { Compare } from "./Compare.tsx";
import { versionKey } from "./keys.ts";
import { Progress } from "./Progress.tsx";
import { useJob } from "./use-job.ts";

/** Other arrangements of what a frame says. The frame itself stays as it is. */
export default function VersionsDialog({
  pageId,
  onClose,
}: {
  pageId: string;
  onClose: () => void;
}) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const [seed, setSeed] = useState(0);
  const [picked, setPicked] = useState("");
  const job = useJob<"versions">(versionKey(doc, pageId, seed), () => ({
    type: "versions",
    doc,
    pageId,
    seed,
  }));
  const found = job.result ?? [];
  const chosen = found.find((c) => c.id === picked) ?? found[0];
  const add = () => {
    if (!chosen) return;
    const name = `${doc.pages[pageId]?.name ?? "Frame"} · ${chosen.name}`.slice(0, 120);
    addedFrame(store, addFrame(store.getState().doc, chosen.doc, name), "Add version");
    onClose();
  };
  return (
    <Dialog title="Other versions" isOpen onOpenChange={(open) => !open && onClose()} wide>
      <div className="gen-split">
        <div className="gen-main">
          <Progress job={job} of={8} />
          <Cards found={found} value={chosen?.id ?? ""} onChange={setPicked} />
        </div>
        <Compare
          sides={[
            { label: "Original", doc, pageId },
            { label: "Version", doc: chosen?.doc ?? null, pageId: chosen?.doc.pageOrder[0] ?? "" },
          ]}
        />
      </div>
      <div className="dialog-actions">
        <Button onPress={() => setSeed((s) => s + 1)} isDisabled={job.busy}>
          <Shuffle size={14} aria-hidden /> Shuffle
        </Button>
        <Button onPress={onClose}>Cancel</Button>
        <Button variant="primary" onPress={add} isDisabled={!chosen}>
          Add as new frame
        </Button>
      </div>
    </Dialog>
  );
}
