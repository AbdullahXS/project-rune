/** Runs the document checks off the main thread. */

import type { RuneDocument } from "@rune/document";
import { type AnalyzeOptions, analyze, type Finding } from "@rune/quality";

export interface CheckRequest {
  seq: number;
  doc: RuneDocument;
  layout: AnalyzeOptions["layout"];
}
export type CheckResponse =
  { seq: number; ok: true; findings: Finding[] } | { seq: number; ok: false; message: string };

self.onmessage = (event: MessageEvent<CheckRequest>) => {
  const { seq, doc, layout } = event.data;
  let response: CheckResponse;
  try {
    response = { seq, ok: true, findings: analyze(doc, { layout }) };
  } catch (error) {
    response = { seq, ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(response);
};
