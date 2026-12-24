import { createId, type LoadResult, loadDocument, type RuneDocument } from "@rune/document";
import { withRetry } from "@rune/engine/errors";
import { useCallback, useEffect, useState } from "react";
import { navigate } from "../app/router.ts";
import { reportError } from "../engine/errors.ts";
import { createKeeper } from "../features/history/keeper.ts";
import { getPlatform } from "../platform/index.ts";
import { bindPageLifecycle, createEditorStore, type EditorStore } from "../store/editor-store.ts";
import { dropLeftover, readLeftover } from "../store/leftover.ts";
import { getSyncEngine } from "../sync/instance.ts";
import { Button } from "../ui/primitives.tsx";
import { openInWorkspace } from "../workspaces/opening.ts";
import { Editor } from "./Editor.tsx";
import { ReopenEditorContext } from "./reopen-context.tsx";
import { EditorStoreContext } from "./store-context.tsx";

type State =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "failed"; message: string }
  | { status: "ready"; store: EditorStore }
  | {
      status: "recovery";
      raw: unknown;
      failure: Extract<LoadResult, { ok: false }>;
      backup: RuneDocument | undefined;
    };

/**
 * The document with the changes that were not stored when the page last closed. When it was changed
 * elsewhere since, that newer one opens and the older changes go to the history.
 */
async function withLeftover(doc: RuneDocument): Promise<RuneDocument> {
  const left = readLeftover(doc.id);
  if (!left) return doc;
  const platform = getPlatform();
  try {
    const stored = await platform.projects.getSummary(doc.id);
    const newer = !stored || left.at >= stored.updatedAt;
    if (newer) await withRetry(() => platform.projects.put(left.doc));
    else if (JSON.stringify(left.doc) !== JSON.stringify(doc)) {
      await platform.versions.add(left.doc, { reason: "auto", at: left.at });
    }
    dropLeftover(doc.id);
    return newer ? left.doc : doc;
  } catch (error) {
    // It stays aside for the next time.
    reportError(error, "unsaved changes");
    return doc;
  }
}

function Recovery({
  id,
  raw,
  failure,
  backup,
}: {
  id: string;
  raw: unknown;
  failure: { message: string };
  backup: RuneDocument | undefined;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  /** As a project of its own: the damaged data stays where it is. */
  const restore = async (doc: RuneDocument) => {
    setProblem(null);
    const copy = {
      ...doc,
      id: createId("d"),
      meta: { ...doc.meta, name: `${doc.meta.name.slice(0, 180)} (restored)` },
    };
    try {
      await withRetry(() => getPlatform().projects.put(copy));
      navigate({ name: "editor", id: copy.id });
    } catch (error) {
      setProblem(reportError(error, "restore project").message);
    }
  };
  const download = () => {
    const blob = new Blob([JSON.stringify(raw, null, 2)], { type: "application/json" });
    void getPlatform().files.save(blob, `${id}-recovered.json`);
  };
  return (
    <div className="screen-center" role="alert">
      <div className="screen-card">
        <h1>This project could not be opened</h1>
        <p>{failure.message}. Your stored data has not been changed or overwritten.</p>
        {problem ? <p role="alert">{problem}</p> : null}
        <div className="row">
          {backup ? (
            <Button variant="primary" onPress={() => void restore(backup)}>
              Restore copy from {new Date(backup.meta.updatedAt).toLocaleString()}
            </Button>
          ) : null}
          <Button variant={backup ? "default" : "primary"} onPress={download}>
            Download raw data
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
      if (!loaded.ok) {
        reportError(new Error(`Project not readable: ${loaded.reason}`), "open project");
        const kept = loadDocument(await platform.backups.get(id).catch(() => undefined));
        if (cancelled) return;
        const backup = kept.ok ? kept.doc : undefined;
        return setState({ status: "recovery", raw, failure: loaded, backup });
      }
      const doc = await withLeftover(loaded.doc);
      if (cancelled) return;
      // It opened, so this is the version to fall back on. A full disk must not stop the editor.
      platform.backups.put(doc).catch((error) => reportError(error, "backup"));
      const keeper = createKeeper(platform.versions);
      keeper.opened(doc).catch((error) => reportError(error, "version"));
      const sync = getSyncEngine();
      store = createEditorStore({
        doc,
        // Local storage stays the source of truth; a linked project is pushed after it is saved.
        save: async (doc) => {
          await withRetry(() => platform.projects.put(doc));
          void sync.notifyLocalChange(doc.id);
          keeper.saved(doc).catch((error) => reportError(error, "version"));
        },
      });
      void sync.notifyLocalChange(id);
      unbind = bindPageLifecycle(store, platform.beforeClose?.bind(platform));
      openInWorkspace(store);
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
      return <Recovery id={id} raw={state.raw} failure={state.failure} backup={state.backup} />;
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
