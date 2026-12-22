import { commit, createId, loadDocument, type RuneDocument } from "@rune/document";
import type { Api } from "../api/client.ts";
import { type ApiError, conflictRevision } from "../api/errors.ts";
import type { CloudLink, PlatformAdapter } from "../platform/types.ts";

export type SyncPhase =
  /** Nothing to do (or not linked). */
  | "idle"
  /** Local edits waiting for the debounce. */
  | "pending"
  | "syncing"
  /** Network down or server unavailable; retrying with backoff. */
  | "offline"
  /** Signed out: edits stay local and dirty until the next sign-in. */
  | "signed-out"
  | "conflict"
  | "error";

export interface SyncStatus {
  phase: SyncPhase;
  message?: string;
  /** Epoch ms of the next automatic retry while `offline`. */
  retryAt?: number;
}

export interface SyncEngineOptions {
  api: Api;
  platform: PlatformAdapter;
  debounceMs?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  now?: () => number;
}

export type SyncResult<T = undefined> = { ok: true; data: T } | { ok: false; message: string };

const IDLE: SyncStatus = { phase: "idle" };

export function describeApiError(error: ApiError): string {
  switch (error.kind) {
    case "network":
      return "Can't reach the server.";
    case "unauthorized":
      return "You're signed out.";
    case "rate_limited":
      return "Too many requests. Try again in a minute.";
    case "too_large":
      return "This project is too large to sync.";
    case "server":
      return "The server had a problem. Try again shortly.";
    default:
      return error.message;
  }
}

export function createSyncEngine(options: SyncEngineOptions) {
  const { api, platform } = options;
  const debounceMs = options.debounceMs ?? 2000;
  const backoffBase = options.backoffBaseMs ?? 2000;
  const backoffMax = options.backoffMaxMs ?? 60_000;
  const now = options.now ?? Date.now;

  const statuses = new Map<string, SyncStatus>();
  const listeners = new Set<() => void>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const attempts = new Map<string, number>();
  const running = new Map<string, Promise<void>>();
  const rerun = new Set<string>();
  let disposed = false;

  const setStatus = (id: string, status: SyncStatus) => {
    if (status.phase === "idle") statuses.delete(id);
    else statuses.set(id, status);
    for (const l of listeners) l();
  };
  const clearTimer = (id: string) => {
    const t = timers.get(id);
    if (t !== undefined) clearTimeout(t);
    timers.delete(id);
  };
  const schedule = (id: string, delay: number, status: SyncStatus) => {
    clearTimer(id);
    if (disposed) return;
    setStatus(id, status);
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        void push(id);
      }, delay),
    );
  };

  const link = (remoteId: string, revision: number, dirty = false): CloudLink => ({
    remoteId,
    baseRevision: revision,
    lastSyncedAt: new Date(now()).toISOString(),
    dirtySinceSync: dirty,
    changeSeq: 0,
  });

  async function readLocal(id: string): Promise<SyncResult<RuneDocument>> {
    const raw = await platform.projects.get(id);
    if (raw === undefined) return { ok: false, message: "This project no longer exists locally." };
    const loaded = loadDocument(raw);
    if (!loaded.ok)
      return { ok: false, message: `The local project is damaged: ${loaded.message}` };
    return { ok: true, data: loaded.doc };
  }

  /** Validate a document that came from the server before it goes anywhere near storage. */
  function validateRemote(name: string, raw: unknown): SyncResult<RuneDocument> {
    const loaded = loadDocument(raw);
    if (!loaded.ok) {
      return {
        ok: false,
        message: `The cloud copy of "${name}" isn't a valid Rune document (${loaded.message}), so it was not downloaded.`,
      };
    }
    return { ok: true, data: loaded.doc };
  }

  const asBody = (doc: RuneDocument) => doc as unknown as Record<string, unknown>;

  async function pushOnce(id: string): Promise<void> {
    const summary = await platform.projects.getSummary(id);
    const cloud = summary?.cloud;
    if (!cloud) return setStatus(id, IDLE);
    if (cloud.conflict) return setStatus(id, { phase: "conflict" });
    if (!cloud.dirtySinceSync) {
      attempts.delete(id);
      return setStatus(id, IDLE);
    }
    if (!api.isSignedIn()) return setStatus(id, { phase: "signed-out" });

    const local = await readLocal(id);
    if (!local.ok) return setStatus(id, { phase: "error", message: local.message });

    setStatus(id, { phase: "syncing" });
    const sentSeq = cloud.changeSeq;
    const res = await api.projects.putDocument(cloud.remoteId, {
      baseRevision: cloud.baseRevision,
      document: asBody(local.data),
    });

    if (res.ok) {
      attempts.delete(id);
      const after = await platform.projects.updateCloud(id, (s) =>
        s.cloud
          ? {
              ...s.cloud,
              baseRevision: res.data.revision,
              lastSyncedAt: new Date(now()).toISOString(),
              // Edits that landed while the request was in flight are still unsynced.
              dirtySinceSync: s.cloud.changeSeq !== sentSeq,
            }
          : undefined,
      );
      if (after?.cloud?.dirtySinceSync) schedule(id, debounceMs, { phase: "pending" });
      else setStatus(id, IDLE);
      return;
    }

    const { error } = res;
    if (error.kind === "conflict") {
      await platform.projects.updateCloud(id, (s) => s.cloud && { ...s.cloud, conflict: true });
      clearTimer(id);
      const current = conflictRevision(error);
      return setStatus(id, {
        phase: "conflict",
        message:
          current !== undefined
            ? `The cloud copy changed (revision ${current}).`
            : "The cloud copy changed.",
      });
    }
    if (error.kind === "unauthorized") return setStatus(id, { phase: "signed-out" });
    if (error.kind === "not_found") {
      // The cloud copy is gone. Never delete local work: just detach it.
      await platform.projects.updateCloud(id, () => null);
      return setStatus(id, {
        phase: "error",
        message: "The cloud copy was deleted, so this project is now local only.",
      });
    }
    if (error.kind === "network" || error.kind === "server" || error.kind === "rate_limited") {
      const n = attempts.get(id) ?? 0;
      attempts.set(id, n + 1);
      const wait = Math.min(backoffBase * 2 ** n, backoffMax);
      return schedule(id, wait, {
        phase: "offline",
        message: describeApiError(error),
        retryAt: now() + wait,
      });
    }
    // Permanent failure (validation, too large…): retrying will not help.
    setStatus(id, { phase: "error", message: describeApiError(error) });
  }

  /** Single-flight per project; edits arriving mid-push trigger exactly one follow-up run. */
  function push(id: string): Promise<void> {
    const active = running.get(id);
    if (active) {
      rerun.add(id);
      return active;
    }
    clearTimer(id);
    const run = pushOnce(id)
      .catch((error: unknown) => {
        console.error("Sync push failed", error);
        setStatus(id, { phase: "error", message: "Sync hit an unexpected problem." });
      })
      .finally(() => {
        running.delete(id);
        if (rerun.delete(id)) void push(id);
      });
    running.set(id, run);
    return run;
  }

  async function notifyLocalChange(id: string): Promise<void> {
    const summary = await platform.projects.getSummary(id);
    const cloud = summary?.cloud;
    if (!cloud || cloud.conflict || !cloud.dirtySinceSync) return;
    if (running.has(id)) {
      rerun.add(id);
      return;
    }
    schedule(id, debounceMs, { phase: "pending" });
  }

  async function upload(id: string): Promise<SyncResult<{ remoteId: string }>> {
    if (!api.isSignedIn()) return { ok: false, message: "Sign in to upload this project." };
    const before = await platform.projects.getSummary(id);
    if (before?.cloud) return { ok: true, data: { remoteId: before.cloud.remoteId } };
    const local = await readLocal(id);
    if (!local.ok) return local;
    const res = await api.projects.create({
      name: local.data.meta.name,
      kind: local.data.meta.kind,
      document: asBody(local.data),
    });
    if (!res.ok) return { ok: false, message: describeApiError(res.error) };
    const remote = res.data;
    await platform.projects.updateCloud(id, (s) =>
      s.cloud
        ? undefined
        : // Edited while uploading: the cloud has the older copy, so stay dirty.
          link(remote.id, remote.revision, s.updatedAt !== before?.updatedAt),
    );
    void notifyLocalChange(id);
    return { ok: true, data: { remoteId: remote.id } };
  }

  /** Make a cloud-only project available locally. Returns the local project id. */
  async function download(remoteId: string): Promise<SyncResult<{ localId: string }>> {
    const existing = (await platform.projects.list()).find((p) => p.cloud?.remoteId === remoteId);
    if (existing) return { ok: true, data: { localId: existing.id } };
    const res = await api.projects.get(remoteId);
    if (!res.ok) return { ok: false, message: describeApiError(res.error) };
    const valid = validateRemote(res.data.name, res.data.document);
    if (!valid.ok) return valid;
    const taken = await platform.projects.getSummary(valid.data.id);
    const doc: RuneDocument = taken ? { ...valid.data, id: createId("d") } : valid.data;
    await platform.projects.put(doc, { cloud: link(remoteId, res.data.revision) });
    return { ok: true, data: { localId: doc.id } };
  }

  /** Replace the local copy with the cloud's current version and clear the conflict. */
  async function adoptCloudVersion(id: string): Promise<SyncResult> {
    const cloud = (await platform.projects.getSummary(id))?.cloud;
    if (!cloud) return { ok: false, message: "This project isn't linked to the cloud." };
    const res = await api.projects.get(cloud.remoteId);
    if (!res.ok) return { ok: false, message: describeApiError(res.error) };
    const valid = validateRemote(res.data.name, res.data.document);
    if (!valid.ok) return valid;
    clearTimer(id);
    await platform.projects.put(
      { ...valid.data, id },
      { cloud: link(cloud.remoteId, res.data.revision) },
    );
    setStatus(id, IDLE);
    return { ok: true, data: undefined };
  }

  /**
   * Keep both: my local version becomes a new local + cloud project (so nothing is lost), and this
   * project is replaced by the cloud's version. Ordered so a failure never loses local edits.
   */
  async function keepBoth(id: string): Promise<SyncResult<{ copyId: string }>> {
    const cloud = (await platform.projects.getSummary(id))?.cloud;
    if (!cloud) return { ok: false, message: "This project isn't linked to the cloud." };
    const mine = await readLocal(id);
    if (!mine.ok) return mine;
    const theirsRes = await api.projects.get(cloud.remoteId);
    if (!theirsRes.ok) return { ok: false, message: describeApiError(theirsRes.error) };
    const theirs = validateRemote(theirsRes.data.name, theirsRes.data.document);
    if (!theirs.ok) return theirs;

    const copyName = `${mine.data.meta.name} (my changes)`.slice(0, 200);
    const renamed = commit(mine.data, [{ type: "meta.update", params: { name: copyName } }], {
      actor: "user",
    });
    if (!renamed.ok) return { ok: false, message: renamed.error.message };
    const copy: RuneDocument = { ...renamed.doc, id: createId("d") };

    const created = await api.projects.create({
      name: copyName,
      kind: copy.meta.kind,
      document: asBody(copy),
    });
    if (!created.ok) return { ok: false, message: describeApiError(created.error) };
    // Mine is safe locally before the original is overwritten.
    await platform.projects.put(copy, { cloud: link(created.data.id, created.data.revision) });
    clearTimer(id);
    await platform.projects.put(
      { ...theirs.data, id },
      { cloud: link(cloud.remoteId, theirsRes.data.revision) },
    );
    setStatus(id, IDLE);
    return { ok: true, data: { copyId: copy.id } };
  }

  /** After sign-in / coming back online: push everything that is waiting. */
  async function resumeAll(): Promise<void> {
    for (const p of await platform.projects.list()) {
      if (p.cloud?.dirtySinceSync && !p.cloud.conflict) {
        attempts.delete(p.id);
        void push(p.id);
      } else if (p.cloud?.conflict) setStatus(p.id, { phase: "conflict" });
    }
  }

  return {
    getStatus: (id: string): SyncStatus => statuses.get(id) ?? IDLE,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    notifyLocalChange,
    /** Push now (skips the debounce). */
    pushNow: push,
    upload,
    download,
    adoptCloudVersion,
    keepBoth,
    resumeAll,
    dispose() {
      disposed = true;
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      listeners.clear();
    },
  };
}

export type SyncEngine = ReturnType<typeof createSyncEngine>;
