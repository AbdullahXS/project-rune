/** What was found in a DXF file, before it becomes a drawing: its size, its unit, what is left out. */
import { DRAFT_UNITS, type DraftUnit } from "@rune/document";
import { type DxfResult, extent, MAX_DXF_BYTES } from "@rune/drafting";
import { useEffect, useMemo, useState } from "react";
import { Button, Dialog, Segmented } from "../../ui/primitives.tsx";
import { ReportList } from "../import-report/ReportList.tsx";
import { useEditorStore } from "../store-context.tsx";
import type { DxfJob } from "./dxf.worker.ts";
import { placeDrafting } from "./make.ts";
import { sizeText } from "./SheetPanel.tsx";
import "./drafting.css";

export default function DxfDialog({ file, onClose }: { file: File; onClose: () => void }) {
  const store = useEditorStore();
  const [unit, setUnit] = useState<DraftUnit | null>(null);
  const [result, setResult] = useState<DxfResult | null>(null);

  useEffect(() => {
    setResult(null);
    if (file.size > MAX_DXF_BYTES)
      return setResult({ ok: false, reason: "The file is larger than 48 MB." });
    const worker = new Worker(new URL("./dxf.worker.ts", import.meta.url), { type: "module" });
    let over = false;
    const fail = () => !over && setResult({ ok: false, reason: "The file could not be read." });
    worker.onmessage = ({ data }: MessageEvent<DxfResult>) => setResult(data);
    worker.onerror = fail;
    file.arrayBuffer().then((buffer) => {
      if (over) return;
      const bytes = new Uint8Array(buffer);
      const job: DxfJob = { bytes, ...(unit && { unit }) };
      worker.postMessage(job, [buffer]);
    }, fail);
    return () => {
      over = true;
      worker.terminate();
    };
  }, [file, unit]);

  const size = useMemo(() => {
    const box = result?.ok ? extent(result.drafting.entities) : null;
    return result?.ok && box ? sizeText(result.drafting, box.x1 - box.x0, box.y1 - box.y0) : null;
  }, [result]);
  const open = () => {
    if (!result?.ok) return;
    const name = file.name.replace(/\.dxf$/i, "").trim();
    if (placeDrafting(store, name, result.drafting)) onClose();
  };
  return (
    <Dialog title={file.name} isOpen onOpenChange={(is) => !is && onClose()}>
      {!result ? (
        <p role="status">Reading…</p>
      ) : result.ok ? (
        <>
          <div className="dr-found">
            <div className="dr-readout">
              <span>Shapes</span>
              <output>{result.report.shapes.toLocaleString("en-GB")}</output>
            </div>
            {size ? (
              <div className="dr-readout">
                <span>Real size</span>
                <output>{size}</output>
              </div>
            ) : null}
            <span className="ct-caption">
              {result.report.guessed ? "The file does not name its unit" : "Unit of the file"}
            </span>
            <Segmented
              label="Unit of the file"
              value={unit ?? result.report.unit}
              options={DRAFT_UNITS.map((id) => ({ id, label: id }))}
              onChange={setUnit}
            />
          </div>
          <ReportList
            kept={[]}
            changed={result.report.changed.map((text) => ({ text }))}
            dropped={result.report.dropped.map((text) => ({ text }))}
          />
        </>
      ) : (
        <p role="alert">{result.reason}</p>
      )}
      <div className="dialog-actions">
        <Button onPress={onClose}>{result && !result.ok ? "Close" : "Cancel"}</Button>
        {result?.ok ? (
          <Button variant="primary" onPress={open}>
            Open
          </Button>
        ) : null}
      </div>
    </Dialog>
  );
}
