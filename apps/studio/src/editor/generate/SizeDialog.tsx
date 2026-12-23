import { SIZE_PRESETS } from "@rune/patterns/sizes";
import { useState } from "react";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { addedFrame } from "./apply.ts";
import { Compare } from "./Compare.tsx";
import { docKey } from "./keys.ts";
import { Progress } from "./Progress.tsx";
import { useJob } from "./use-job.ts";

const valid = (n: number) => Number.isInteger(n) && n >= 64 && n <= 8000;

/** The frame at another size, as a new frame. */
export default function SizeDialog({ pageId, onClose }: { pageId: string; onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const own = doc.pages[pageId]?.artboard;
  const [size, setSize] = useState({ width: "1080", height: "1920" });
  const width = Number(size.width);
  const height = Number(size.height);
  const ok = valid(width) && valid(height) && (width !== own?.width || height !== own?.height);
  const job = useJob<"adapt">(
    ok ? `adapt:${docKey(doc)}:${pageId}:${width}x${height}` : null,
    () => ({
      type: "adapt",
      doc,
      pageId,
      width,
      height,
    }),
  );
  const made = job.result;
  const preset = SIZE_PRESETS.find((p) => p.width === width && p.height === height);
  const add = () => {
    if (!made) return;
    // The ids in the answer are new, but the project may have changed since it was made.
    if (addedFrame(store, made, "Add size")) onClose();
  };
  return (
    <Dialog title="Other size" isOpen onOpenChange={(open) => !open && onClose()} wide>
      <div className="gen-split gen-split-form">
        <div className="gen-main gen-form">
          <label>
            <span className="field-label">Size</span>
            <select
              className="input"
              value={preset?.id ?? ""}
              onChange={(e) => {
                const p = SIZE_PRESETS.find((s) => s.id === e.target.value);
                if (p) setSize({ width: String(p.width), height: String(p.height) });
              }}
            >
              <option value="">Custom</option>
              {SIZE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} · {p.width} × {p.height}
                </option>
              ))}
            </select>
          </label>
          <div className="gen-pair">
            {(["width", "height"] as const).map((side) => (
              <label key={side}>
                <span className="field-label">{side === "width" ? "Width" : "Height"}</span>
                <input
                  className="input"
                  inputMode="numeric"
                  value={size[side]}
                  aria-invalid={!valid(Number(size[side]))}
                  onChange={(e) => setSize((s) => ({ ...s, [side]: e.target.value }))}
                />
              </label>
            ))}
          </div>
          <Progress job={job} />
          {made?.method === "rearranged" ? <p className="gen-note">Arranged anew</p> : null}
          {made?.omitted.length ? (
            <p className="gen-note">Without {made.omitted.join(", ")}</p>
          ) : null}
        </div>
        <Compare
          sides={[
            { label: "Original", doc, pageId },
            { label: "New size", doc: made?.preview ?? null, pageId: made?.pageId ?? "" },
          ]}
        />
      </div>
      <div className="dialog-actions">
        <Button onPress={onClose}>Cancel</Button>
        <Button variant="primary" onPress={add} isDisabled={!made}>
          Add as new frame
        </Button>
      </div>
    </Dialog>
  );
}
