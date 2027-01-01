/**
 * Keeps projects in `.rune` files of the person's choice up to date (the app on a computer). Rune works
 * in its own library; a moment after the last change the whole project goes into its file.
 */
import { loadDocument } from "@rune/document";
import { createStore, useStore } from "zustand";
import { reportError } from "../../engine/errors.ts";
import { getPlatform, type PlatformAdapter } from "../../platform/index.ts";
import type { ProjectFile } from "../../platform/types.ts";
import { runeFileName } from "../rune-file.ts";

/** A project is written once nothing has changed in it for this long. */
export const QUIET_MS = 10_000;
const LOOK_EVERY_MS = 5_000;
/** What could not be written is tried again after this long, not at every look. */
export const AGAIN_MS = 60_000;

export interface FileState {
  files: Record<string, ProjectFile>;
  /** The project that is being written. */
  writing: string | null;
  /** Why the last write failed, by project. */
  problems: Record<string, string>;
}

type Pack = typeof import("../project-files.ts").runeFileOf;

export function createFileKeeper(
  platform: () => PlatformAdapter,
  pack: Pack = async (doc) => (await import("../project-files.ts")).runeFileOf(doc),
) {
  const store = createStore<FileState>(() => ({ files: {}, writing: null, problems: {} }));
  const failed = new Map<string, { version: string; at: number }>();
  let tail: Promise<unknown> = Promise.resolve();
  /** One file at a time: the same one is never written twice at once. */
  const queued = <T>(work: () => Promise<T>): Promise<T> => {
    const run = tail.then(work);
    tail = run.catch(() => {});
    return run;
  };

  const refresh = async () => {
    const files = (await platform().projectFiles?.list()) ?? {};
    store.setState({ files });
    return files;
  };

  const write = async (id: string, over: boolean) => {
    const { projects, projectFiles } = platform();
    const summary = await projects.getSummary(id);
    const loaded = loadDocument(await projects.get(id));
    if (!projectFiles || !summary) return;
    store.setState({ writing: id });
    try {
      if (!loaded.ok) throw new Error(loaded.message);
      const { file, missing } = await pack(loaded.doc);
      // The file there may be whole. "Save a copy" makes one without them, and says so.
      if (missing > 0) {
        const files = missing === 1 ? "1 file" : `${missing} files`;
        throw new Error(
          `${files} of this project ${missing === 1 ? "is" : "are"} not on this device. The project file stays as it was.`,
        );
      }
      await projectFiles.write(id, file, summary.updatedAt, over);
      failed.delete(id);
      store.setState(({ problems: { [id]: _, ...problems } }) => ({ problems }));
    } catch (error) {
      failed.set(id, { version: summary.updatedAt, at: Date.now() });
      const said = error instanceof Error ? error.message : String(error);
      store.setState(({ problems }) => ({ problems: { ...problems, [id]: said } }));
      throw error;
    } finally {
      store.setState({ writing: null });
      await refresh();
    }
  };

  /** Writes what changed since it was last written. `quiet`: only what nobody is working on now. */
  const catchUp = (quiet: boolean) =>
    queued(async () => {
      const files = await refresh();
      for (const [id, file] of Object.entries(files)) {
        const summary = await platform().projects.getSummary(id);
        if (!summary || summary.updatedAt === file.version) continue;
        if (quiet && Date.now() - Date.parse(summary.updatedAt) < QUIET_MS) continue;
        // Somebody else's work is only replaced when the person says so.
        if (file.now !== "ready") {
          const said =
            file.now === "changed"
              ? "The file was changed outside Rune."
              : "The file is not there.";
          store.setState(({ problems }) => ({ problems: { ...problems, [id]: said } }));
          continue;
        }
        const last = failed.get(id);
        if (quiet && last?.version === summary.updatedAt && Date.now() - last.at < AGAIN_MS) {
          continue;
        }
        await write(id, false).catch((error) => reportError(error, "project file"));
      }
    });

  return {
    store,
    refresh,
    catchUp,
    /** Asks for a file and writes the project there. False when cancelled. */
    async choose(id: string): Promise<boolean> {
      const { projects, projectFiles } = platform();
      const name = (await projects.getSummary(id))?.name;
      if (!projectFiles || name === undefined) return false;
      if ((await projectFiles.choose(id, runeFileName(name))) === null) return false;
      await queued(() => write(id, true));
      return true;
    },
    /** Now, also over a file that was changed elsewhere. */
    save: (id: string) => queued(() => write(id, true)),
    forget: (id: string) =>
      queued(async () => {
        await platform().projectFiles?.forget(id);
        store.setState(({ problems: { [id]: _, ...problems } }) => ({ problems }));
        await refresh();
      }),
    /** From the start of the app on. What was left behind when it last ended is written first. */
    begin(): () => void {
      if (!platform().projectFiles) return () => {};
      // Said on the screen: this work goes on by itself, and its dialog is seldom open.
      const stop = store.subscribe(({ problems }) => {
        if (Object.keys(problems).length === 0) return;
        stop();
        void import("./FileNotice.tsx").then((m) => m.showFileNotice());
      });
      const look = (quiet: boolean) =>
        void catchUp(quiet).catch((error) => reportError(error, "project file"));
      look(false);
      const timer = setInterval(() => look(true), LOOK_EVERY_MS);
      return () => {
        stop();
        clearInterval(timer);
      };
    },
  };
}

export const projectFiles = createFileKeeper(getPlatform);
export const useProjectFiles = () => useStore(projectFiles.store);
