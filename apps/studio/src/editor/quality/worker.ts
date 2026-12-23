/** Runs the document checks off the main thread. A newer request cancels the one running. */

import type { RuneDocument } from "@rune/document";
import { type Score, scorePage } from "@rune/engine/score";
import { type Suggestion, suggestSteps } from "@rune/engine/suggest";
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
/** Asked for only while the panel is open: scoring and trying ideas costs more than checking. */
export interface AdviseRequest {
  seq: number;
  advise: string;
}

export interface Advice {
  score: Score;
  suggestions: Suggestion[];
}

export type CheckResponse =
  | { seq: number; ok: true; findings: Finding[] }
  | { seq: number; ok: false; message: string }
  | { seq: number; advice: Advice | null };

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

/** The score uses the measured boxes; each idea is tried on the document alone. */
async function advise(seq: number, pageId: string) {
  let advice: Advice | null = null;
  try {
    if (!doc?.pages[pageId]) return;
    await pause();
    if (seq !== latest) return;
    const steps = suggestSteps(doc, pageId);
    let step = steps.next();
    while (!step.done) {
      await pause();
      if (seq !== latest) return;
      step = steps.next();
    }
    const boxes = layouts.get(pageId)?.find((l) => l.viewport === "desktop")?.boxes;
    advice = {
      score: scorePage(doc, pageId, boxes ? { boxes } : {}),
      suggestions: step.value.suggestions,
    };
  } catch (error) {
    console.error("The design score failed", error);
  }
  self.postMessage({ seq, advice } satisfies CheckResponse);
}

self.onmessage = (event: MessageEvent<CheckRequest | AdviseRequest>) => {
  if ("advise" in event.data) {
    void advise(event.data.seq, event.data.advise);
    return;
  }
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
