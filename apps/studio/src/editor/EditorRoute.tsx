import { type LoadResult, loadDocument } from "@rune/document";
import { useEffect, useState } from "react";
import { navigate } from "../app/router.ts";
import { getPlatform } from "../platform/index.ts";
import { bindPageLifecycle, createEditorStore, type EditorStore } from "../store/editor-store.ts";
import { Button } from "../ui/primitives.tsx";
import { Editor } from "./Editor.tsx";
import { EditorStoreContext } from "./store-context.tsx";

type State =
  | { status: "loading" }
  | { status: "missing" }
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

  useEffect(() => {
    let cancelled = false;
    let store: EditorStore | undefined;
    let unbind: (() => void) | undefined;
    (async () => {
      const platform = getPlatform();
      const raw = await platform.projects.get(id);
      if (cancelled) return;
      if (raw === undefined) return setState({ status: "missing" });
      const loaded = loadDocument(raw);
      if (!loaded.ok) return setState({ status: "recovery", raw, failure: loaded });
      store = createEditorStore({ doc: loaded.doc, save: (doc) => platform.projects.put(doc) });
      unbind = bindPageLifecycle(store);
      setState({ status: "ready", store });
    })().catch((error) => {
      console.error("Failed to open project", error);
      if (!cancelled) setState({ status: "missing" });
    });
    return () => {
      cancelled = true;
      unbind?.();
      if (store) {
        void store.getState().flush();
        store.dispose();
      }
    };
  }, [id]);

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
            <p>It may have been deleted, or it lives in a different browser.</p>
            <div>
              <Button variant="primary" onPress={() => navigate({ name: "home" })}>
                Back to projects
              </Button>
            </div>
          </div>
        </div>
      );
    case "recovery":
      return <Recovery id={id} raw={state.raw} failure={state.failure} />;
    case "ready":
      return (
        <EditorStoreContext.Provider value={state.store}>
          <Editor />
        </EditorStoreContext.Provider>
      );
  }
}
