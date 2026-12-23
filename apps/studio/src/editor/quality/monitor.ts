/**
 * Re-checks the document after it stops changing, when the browser is idle; one monitor per open
 * editor. A newer edit cancels the pass that is running.
 */
import type { RuneDocument } from "@rune/document";
import type { Finding, LayoutInput } from "@rune/quality";
import { createStore } from "zustand/vanilla";
import type { EditorStore } from "../../store/editor-store.ts";
import { documentDelta } from "./delta.ts";
import { createMeasurer } from "./measure.ts";
import { idle } from "./slices.ts";
import type { Advice, AdviseRequest, CheckRequest, CheckResponse } from "./worker.ts";

export interface QualityState {
  findings: Finding[];
  /** The document and page the findings describe; `null` before the first check. */
  checked: { doc: RuneDocument; pageId: string } | null;
  error: string | null;
  /** Whether layout checks (overflow, small text, tap targets) could run. */
  measured: boolean;
  /** The open page's measured boxes, for scoring and for showing where things are. */
  layout: LayoutInput[] | null;
  /** Score and suggestions for one version of a page, once someone has asked. */
  advice: (Advice & { doc: RuneDocument; pageId: string }) | null;
}

const DEBOUNCE_MS = 500;

export function createMonitor(editor: EditorStore) {
  const state = createStore<QualityState>(() => ({
    findings: [],
    checked: null,
    error: null,
    measured: true,
    layout: null,
    advice: null,
  }));
  let advising: { seq: number; doc: RuneDocument; pageId: string } | null = null;
  const measurer = createMeasurer();
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: AbortController | null = null;
  /** What the worker has, and the layout it was last given. */
  let sent: RuneDocument | null = null;
  let sentLayout: LayoutInput[] | null = null;
  let seq = 0;
  let pending: { seq: number; doc: RuneDocument; pageId: string; measured: boolean } | null = null;

  const onMessage = (event: MessageEvent<CheckResponse>) => {
    const response = event.data;
    if ("advice" in response) {
      if (advising?.seq !== response.seq || response.seq !== seq || !response.advice) return;
      state.setState({
        advice: { ...response.advice, doc: advising.doc, pageId: advising.pageId },
      });
      return;
    }
    // Only the newest request counts; older answers describe a document that is gone.
    if (!pending || response.seq !== pending.seq || response.seq !== seq) return;
    const checked = { doc: pending.doc, pageId: pending.pageId };
    state.setState(
      response.ok
        ? { findings: response.findings, checked, error: null, measured: pending.measured }
        : { findings: [], checked, error: response.message },
    );
  };

  const check = async (signal: AbortSignal) => {
    await idle();
    if (signal.aborted) return;
    const { doc, activePageId: pageId } = editor.getState();
    const mine = ++seq;
    let layout: LayoutInput[] | null = null;
    let measured = true;
    try {
      layout = await measurer.measure(doc, pageId, signal);
    } catch (error) {
      if (signal.aborted) return;
      console.error("Layout measurement failed", error);
      measured = false;
      measurer.dispose();
    }
    if (signal.aborted) return;
    if (!worker) {
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = onMessage;
      worker.onerror = () =>
        state.setState({ error: "The checks could not run.", checked: pending });
      sent = null;
      sentLayout = null;
    }
    const request: CheckRequest = {
      seq: mine,
      pageId,
      ...(sent ? { delta: documentDelta(sent, doc) } : { doc }),
      ...(layout && layout !== sentLayout && { layout }),
    };
    sent = doc;
    if (layout) sentLayout = layout;
    pending = { seq: mine, doc, pageId, measured };
    state.setState({ layout });
    worker.postMessage(request);
  };

  const schedule = () => {
    clearTimeout(timer);
    running?.abort();
    running = new AbortController();
    const { signal } = running;
    seq++;
    timer = setTimeout(() => void check(signal), DEBOUNCE_MS);
  };

  const unsubscribe = editor.subscribe((next, previous) => {
    if (next.doc !== previous.doc || next.activePageId !== previous.activePageId) schedule();
  });
  schedule();

  return {
    state,
    /** Works out the score and suggestions for what was last checked, if that is still current. */
    advise() {
      const { checked, advice } = state.getState();
      if (!worker || !checked || checked.doc !== editor.getState().doc) return;
      if (advice?.doc === checked.doc && advice.pageId === checked.pageId) return;
      if (advising?.seq === seq) return;
      advising = { seq, ...checked };
      worker.postMessage({ seq, advise: checked.pageId } satisfies AdviseRequest);
    },
    dispose() {
      clearTimeout(timer);
      running?.abort();
      unsubscribe();
      worker?.terminate();
      worker = null;
      measurer.dispose();
      state.setState({ checked: null, findings: [], layout: null, advice: null });
    },
  };
}

export type Monitor = ReturnType<typeof createMonitor>;
