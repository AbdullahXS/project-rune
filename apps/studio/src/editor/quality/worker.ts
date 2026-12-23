/** Runs the document checks off the main thread. A newer request cancels the one running. */

import type { RuneDocument } from "@rune/document";
import { createAnalyzer, type Finding, type LayoutInput } from "@rune/quality";
import { applyDelta, type DocumentDelta } from "./delta.ts";

export interface CheckRequest {
  seq: number;
  /** The whole document the first time, then only what changed. */
  doc?: RuneDocument;
  delta?: DocumentDelta;
  pageId: string;
  /** Left out when the page lays out as it did last time. */
  layout?: LayoutInput[] | undefined;
}
export type CheckResponse =
  { seq: number; ok: true; findings: Finding[] } | { seq: number; ok: false; message: string };

const analyzer = createAnalyzer();
const layouts = new Map<string, LayoutInput[]>();
let doc: RuneDocument | null = null;
let latest = 0;

/** Lets a newer request be received. A timer would be slowed down in a background tab. */
const pause = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });

async function check(seq: number, pageId: string) {
  let response: CheckResponse;
  try {
    if (!doc) throw new Error("No document to check.");
    const steps = analyzer.run(doc, { layout: layouts.get(pageId) });
    let step = steps.next();
    while (!step.done) {
      await pause();
      if (seq !== latest) return;
      step = steps.next();
    }
    response = { seq, ok: true, findings: step.value };
  } catch (error) {
    response = { seq, ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(response);
}

self.onmessage = (event: MessageEvent<CheckRequest>) => {
  const { seq, pageId, delta, layout } = event.data;
  // Deltas build on each other, so every one is applied even when its check is cancelled.
  if (event.data.doc) doc = event.data.doc;
  else if (doc && delta) doc = applyDelta(doc, delta);
  if (layout) {
    layouts.set(
      pageId,
      layout.map((l) => ({ ...l, pageId })),
    );
  }
  latest = seq;
  void check(seq, pageId);
};
