/** Re-checks the document shortly after it stops changing; one monitor per open editor. */
import type { RuneDocument } from "@rune/document";
import type { Finding } from "@rune/quality";
import { createStore } from "zustand/vanilla";
import type { EditorStore } from "../../store/editor-store.ts";
import { measurePage } from "./measure.ts";
import type { CheckResponse } from "./worker.ts";

export interface QualityState {
  findings: Finding[];
  /** The document and page the findings describe; `null` before the first check. */
  checked: { doc: RuneDocument; pageId: string } | null;
  error: string | null;
  /** Whether layout checks (overflow, small text, tap targets) could run. */
  measured: boolean;
}

const DEBOUNCE_MS = 500;

export function createMonitor(editor: EditorStore) {
  const state = createStore<QualityState>(() => ({
    findings: [],
    checked: null,
    error: null,
    measured: true,
  }));
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;
  let pending: { seq: number; doc: RuneDocument; pageId: string; measured: boolean } | null = null;
  let stopped = false;

  const onMessage = (event: MessageEvent<CheckResponse>) => {
    const response = event.data;
    // Only the newest request counts; older answers describe a document that is gone.
    if (!pending || response.seq !== pending.seq) return;
    const checked = { doc: pending.doc, pageId: pending.pageId };
    state.setState(
      response.ok
        ? { findings: response.findings, checked, error: null, measured: pending.measured }
        : { findings: [], checked, error: response.message },
    );
  };

  const check = async () => {
    const { doc, activePageId: pageId } = editor.getState();
    const mine = ++seq;
    let layout: Awaited<ReturnType<typeof measurePage>> | undefined;
    try {
      layout = await measurePage(doc, pageId);
    } catch (error) {
      console.error("Layout measurement failed", error);
    }
    if (stopped || mine !== seq) return;
    if (!worker) {
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = onMessage;
      worker.onerror = () =>
        state.setState({ error: "The checks could not run.", checked: pending });
    }
    pending = { seq: mine, doc, pageId, measured: layout !== undefined };
    worker.postMessage({ seq: mine, doc, layout });
  };

  const schedule = () => {
    clearTimeout(timer);
    seq++;
    timer = setTimeout(() => void check(), DEBOUNCE_MS);
  };

  const unsubscribe = editor.subscribe((next, previous) => {
    if (next.doc !== previous.doc || next.activePageId !== previous.activePageId) schedule();
  });
  schedule();

  return {
    state,
    dispose() {
      stopped = true;
      clearTimeout(timer);
      unsubscribe();
      worker?.terminate();
      state.setState({ checked: null, findings: [] });
    },
  };
}

export type Monitor = ReturnType<typeof createMonitor>;
