import { type LoadResult, loadDocument } from "@rune/document";
import { withRetry } from "@rune/engine/errors";
import { useCallback, useEffect, useState } from "react";
import { navigate } from "../app/router.ts";
import { reportError } from "../engine/errors.ts";
import { getPlatform } from "../platform/index.ts";
import { bindPageLifecycle, createEditorStore, type EditorStore } from "../store/editor-store.ts";
import { getSyncEngine } from "../sync/instance.ts";
import { Button } from "../ui/primitives.tsx";
import { Editor } from "./Editor.tsx";
import { ReopenEditorContext } from "./reopen-context.tsx";
import { EditorStoreContext } from "./store-context.tsx";

type State =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "failed"; message: string }
  | { status: "ready"; store: EditorStore }
  | { status: "recovery"; raw: unknown; failure: Extract<LoadResult, { ok: false }> };

function Recovery({
  id,
  raw,
  failure,
}: {
  id: string;
  raw: unknown;
  failure: { message: string };
}) {
  const download = () => {
    const blob = new Blob([JSON.stringify(raw, null, 2)], { type: "application/json" });
    void getPlatform().files.save(blob, `${id}-recovered.json`);
  };
  return (
    <div className="screen-center" role="alert">
      <div className="screen-card">
        <h1>This project could not be opened</h1>
        <p>{failure.message}. Your stored data has not been changed or overwritten.</p>
        <div className="row">
          <Button variant="primary" onPress={download}>
            Download raw data (.json)
          </Button>
          <Button onPress={() => navigate({ name: "home" })}>Back to projects</Button>
        </div>
      </div>
    </div>
  );
}

export function EditorRoute({ id }: { id: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [epoch, setEpoch] = useState(0);
  const reopen = useCallback(() => setEpoch((e) => e + 1), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: epoch forces a reload from storage
  useEffect(() => {
    let cancelled = false;
    let store: EditorStore | undefined;
    let unbind: (() => void) | undefined;
    let release: (() => void) | undefined;
    (async () => {
      const platform = getPlatform();
      // While an editor is open, unused files are not collected (undo may bring them back).
      release = platform.blobs.holdForEditor();
      if (cancelled) release();
      const raw = await withRetry(() => platform.projects.get(id));
      if (cancelled) return;
      if (raw === undefined) return setState({ status: "missing" });
      const loaded = loadDocument(raw);
      if (!loaded.ok) return setState({ status: "recovery", raw, failure: loaded });
      const sync = getSyncEngine();
      store = createEditorStore({
        doc: loaded.doc,
        // Local storage stays the source of truth; a linked project is pushed after it is saved.
        save: async (doc) => {
          await withRetry(() => platform.projects.put(doc));
          void sync.notifyLocalChange(doc.id);
        },
      });
      void sync.notifyLocalChange(id);
      unbind = bindPageLifecycle(store);
      setState({ status: "ready", store });
    })().catch((error) => {
      const { message } = reportError(error, "open project");
      if (!cancelled) setState({ status: "failed", message });
    });
    return () => {
      cancelled = true;
      unbind?.();
      release?.();
      if (store) {
        void store.getState().flush();
        store.dispose();
      }
    };
  }, [id, epoch]);

  switch (state.status) {
    case "loading":
      return (
        <div className="screen-center">
          <p className="hint">Opening project…</p>
        </div>
      );
    case "missing":
      return (
        <div className="screen-center">
          <div className="screen-card">
            <h1>Project not found</h1>
            <p>It may have been deleted, or it is on another device.</p>
            <div>
              <Button variant="primary" onPress={() => navigate({ name: "home" })}>
                Back to projects
              </Button>
            </div>
          </div>
        </div>
      );
    case "failed":
      return (
        <div className="screen-center" role="alert">
          <div className="screen-card">
            <h1>The project could not be opened</h1>
            <p>{state.message} Your saved work is not affected.</p>
            <div className="row">
              <Button
                variant="primary"
                onPress={() => {
                  setState({ status: "loading" });
                  reopen();
                }}
              >
                Try again
              </Button>
              <Button onPress={() => navigate({ name: "home" })}>Back to projects</Button>
            </div>
          </div>
        </div>
      );
    case "recovery":
      return <Recovery id={id} raw={state.raw} failure={state.failure} />;
    case "ready":
      return (
        <ReopenEditorContext.Provider value={reopen}>
          <EditorStoreContext.Provider value={state.store}>
            <Editor />
          </EditorStoreContext.Provider>
        </ReopenEditorContext.Provider>
      );
  }
}
