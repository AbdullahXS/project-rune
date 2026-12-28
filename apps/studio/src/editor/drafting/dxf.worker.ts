/** Reads a DXF file away from the page, so that a large one never freezes it. */
import type { DraftUnit } from "@rune/document";
import { type DxfResult, readDxf } from "@rune/drafting";

export interface DxfJob {
  bytes: Uint8Array;
  unit?: DraftUnit;
}
self.onmessage = ({ data }: MessageEvent<DxfJob>) => {
  let result: DxfResult;
  try {
    result = readDxf(data.bytes, data.unit ? { unit: data.unit } : {});
  } catch {
    result = { ok: false, reason: "This file is damaged and cannot be read." };
  }
  self.postMessage(result);
};
