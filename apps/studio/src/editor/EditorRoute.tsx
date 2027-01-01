import { type LoadResult, loadDocument, type RuneDocument } from "@rune/document";
import { withRetry } from "@rune/engine/errors";
import { useCallback, useEffect, useState } from "react";
import { navigate } from "../app/router.ts";
import { arrive } from "../comments/arrival.ts";
import { reportError } from "../engine/errors.ts";
import { createKeeper } from "../features/history/keeper.ts";
import { getPlatform } from "../platform/index.ts";
import { bindPageLifecycle, createEditorStore, type EditorStore } from "../store/editor-store.ts";
import { currentGesture, pointerDown, typing } from "../store/gesture.ts";
import { type Known, keepUnsaved } from "../store/leftover.ts";
import { createSaver } from "../store/saver.ts";
import { holdOpen } from "../sync/editor-lock.ts";
import { getSyncEngine } from "../sync/instance.ts";
import { Button } from "../ui/primitives.tsx";
import { openInWorkspace } from "../workspaces/opening.ts";
import { Editor } from "./Editor.tsx";
import { Recovery } from "./Recovery.tsx";
import { ReopenEditorContext } from "./reopen-context.tsx";
import { EditorStoreContext } from "./store-context.tsx";
import { NOT_IN_DESIGN, withLeftover } from "./with-leftover.ts";
import "../features/desktop/project-file.css";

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

function ReplacedNotice({ onClose }: { onClose: () => void }) {
  return (
    <div className="file-notice" role="alert">
      <p>
        <strong>Your changes are in the history</strong>
        <span>
          This project was changed elsewhere at the same time, and the two did not fit together.
          Look for “{NOT_IN_DESIGN}”.
        </span>
      </p>
      <Button onPress={onClose}>Close</Button>
    </div>
  );
}

/** How long to wait while somebody draws or types, before what another tab stored comes in. */
const BUSY_MS = 1500;

export function EditorRoute({ id }: { id: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [epoch, setEpoch] = useState(0);
  /** The project in which changes went to the history, as another version took their place. */
  const [replaced, setReplaced] = useState<string | null>(null);
  const reopen = useCallback(() => setEpoch((e) => e + 1), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: epoch forces a reload from storage
  useEffect(() => {
    let cancelled = false;
    let store: EditorStore | undefined;
    let unbind: (() => void) | undefined;
    let release: (() => void) | undefined;
    let close: (() => void) | undefined;
    let known: (() => Known) | undefined;
    let stopRole: (() => void) | undefined;
    let detach: (() => void) | undefined;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      const platform = getPlatform();
      const sync = getSyncEngine();
      // While an editor is open, unused files are not collected (undo may bring them back).
      release = platform.blobs.holdForEditor();
      if (cancelled) release();
      // And the stored copy is not replaced under it.
      close = await holdOpen(id);
      if (cancelled) return close();
      // Before the project itself: read after it, a newer one could pass for the one opened.
      const summary = await withRetry(() => platform.projects.getSummary(id));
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
      // Opened by its address or its file: then it is wanted again.
      if (summary?.deletedAt) await platform.projects.setDeleted(id, null);
      const doc = await withLeftover(loaded.doc, () => setReplaced(id));
      if (cancelled) return;
      const opened =
        doc === loaded.doc ? summary : await withRetry(() => platform.projects.getSummary(id));
      if (cancelled) return;
      // It opened, so this is the version to fall back on. A full disk must not stop the editor.
      platform.backups.put(doc).catch((error) => reportError(error, "backup"));
      const keeper = createKeeper(platform.versions);
      keeper.opened(doc).catch((error) => reportError(error, "version"));
      const saver = createSaver(platform.projects, doc, opened, () => store?.getState().role);
      known = saver.known;
      const busy = () => currentGesture() !== null || pointerDown() || typing();
      /** Another tab of this person stored something: it comes in here as well. */
      const catchUp = async () => {
        if (busy()) return later();
        await store
          ?.getState()
          .takeIn((mine) => (busy() || cancelled ? null : saver.together(mine)), saver.keep);
        if (saver.behind()) later();
      };
      const later = () => {
        clearTimeout(waiting);
        if (!cancelled) waiting = setTimeout(() => void catchUp(), BUSY_MS);
      };
      store = createEditorStore({
        doc,
        role: summary?.cloud?.role ?? undefined,
        // Local storage stays the source of truth; a linked project is pushed after it is saved.
        save: async (doc) => {
          if (!(await withRetry(() => saver.save(doc)))) {
            // Something else took its place meanwhile. This goes to the history, not over it.
            await platform.versions.add(doc, { reason: "auto", label: NOT_IN_DESIGN });
            setReplaced(id);
            if (!cancelled) reopen();
            return;
          }
          if (saver.behind()) later();
          void sync.notifyLocalChange(doc.id);
          keeper.saved(doc).catch((error) => reportError(error, "version"));
        },
      });
      const { takeIn } = store.getState();
      detach = sync.attach(id, {
        busy,
        takeIn: async (make, put) => {
          if (saver.behind()) await catchUp();
          if (saver.behind()) return false;
          return takeIn(make, async (doc) => {
            const stored = await put(doc, saver);
            // This editor goes on with the copy it has just stored.
            if (stored) saver.took(doc, await platform.projects.getSummary(id));
            else if (!cancelled) reopen();
            return stored;
          });
        },
      });
      void sync.notifyLocalChange(id);
      // The role may be learned, or change, while the project is open.
      const readRole = async () => {
        const role = (await platform.projects.getSummary(id))?.cloud?.role ?? undefined;
        if (!cancelled && store?.getState().role !== role) store?.setState({ role });
      };
      let phase = sync.getStatus(id).phase;
      stopRole = sync.subscribe(() => {
        const before = phase;
        phase = sync.getStatus(id).phase;
        if (phase === "idle" && before !== "idle") void readRole().catch(() => {});
      });
      void sync
        .learnRole(id)
        .then(readRole)
        .catch(() => {});
      unbind = bindPageLifecycle(store, platform.beforeClose?.bind(platform), known);
      openInWorkspace(store);
      arrive(store);
      setState({ status: "ready", store });
    })().catch((error) => {
      const { message } = reportError(error, "open project");
      if (!cancelled) setState({ status: "failed", message });
    });
    return () => {
      cancelled = true;
      clearTimeout(waiting);
      unbind?.();
      stopRole?.();
      detach?.();
      release?.();
      if (store) {
        const { getState, dispose } = store;
        const left = new Date();
        const settled = () => {
          // Nobody is there to try again: it waits for the next opening.
          if (getState().saveState !== "saved" && !keepUnsaved(getState().doc, known?.(), left))
            void import("./UnsavedNotice.tsx").then((m) => m.showUnsavedNotice());
          close?.();
        };
        // Still open until the last change is stored.
        void getState().flush().then(settled);
        dispose();
      } else close?.();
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
            {replaced === id ? <ReplacedNotice onClose={() => setReplaced(null)} /> : null}
          </EditorStoreContext.Provider>
        </ReopenEditorContext.Provider>
      );
  }
}
