import { assetFiles, commit, createId, loadDocument, type RuneDocument } from "@rune/document";
import type { Api, RemoteProject, RemoteProjectSummary } from "../api/client.ts";
import { type ApiError, conflictRevision } from "../api/errors.ts";
import { errorMessage } from "../api/messages.ts";
import { reportError } from "../engine/errors.ts";
import type { CloudLink, PlatformAdapter } from "../platform/types.ts";
import {
  type AssetLedger,
  createAssetLedger,
  createAssetSync,
  type LocalOnlyReason,
} from "./assets.ts";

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
  ledger?: AssetLedger;
  /**
   * Runs `write` only while no editor is open in this browser, so a refresh can never be
   * overwritten by an editor still holding the older document. Returns false when skipped.
   */
  whileNoEditor?: (write: () => Promise<void>) => Promise<boolean>;
}

const withEditorLock = async (write: () => Promise<void>): Promise<boolean> => {
  if (!globalThis.navigator?.locks) {
    await write();
    return true;
  }
  // The same lock `blobs.holdForEditor` shares for as long as an editor is open.
  return (await navigator.locks.request("rune-editor:rune", { ifAvailable: true }, async (lock) => {
    if (!lock) return false;
    await write();
    return true;
  })) as boolean;
};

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

/** Shown when a push is refused for good. */
function pushFailure(error: ApiError): string {
  if (error.kind === "forbidden")
    return "You can only view this project now. Your changes stay on this device.";
  if (error.kind === "too_large" || error.code === "document_too_large")
    return describeApiError(error);
  return errorMessage(error);
}

export interface LocalOnlyFile {
  assetId: string;
  name: string;
  /** Too large for the server's upload limit, or a kind it does not take. */
  reason: LocalOnlyReason;
}

export function createSyncEngine(options: SyncEngineOptions) {
  const { api, platform } = options;
  const debounceMs = options.debounceMs ?? 2000;
  const backoffBase = options.backoffBaseMs ?? 2000;
  const backoffMax = options.backoffMaxMs ?? 60_000;
  const now = options.now ?? Date.now;
  const whileNoEditor = options.whileNoEditor ?? withEditorLock;
  const ledger =
    options.ledger ??
    createAssetLedger(typeof localStorage === "undefined" ? undefined : localStorage);
  const assets = createAssetSync(api, platform, ledger);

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
    // Files first: a document must never reach the cloud naming files that are not there.
    const prepared = await assets.push(cloud.remoteId, local.data);
    if (!prepared.ok) return pushError(id, prepared.error);
    const res = await api.projects.putDocument(cloud.remoteId, {
      baseRevision: cloud.baseRevision,
      document: asBody(prepared.document),
    });

    if (res.ok) {
      const large = Object.values(local.data.assets)
        .flatMap(assetFiles)
        .filter((f) => f.large);
      const resend = await assets.confirm(
        cloud.remoteId,
        prepared.unconfirmed,
        new Set(large.map((f) => f.sha256)),
      );
      if (typeof resend !== "boolean") {
        // The document is saved; stay dirty so the files are checked again.
        await platform.projects.updateCloud(
          id,
          (s) => s.cloud && { ...s.cloud, baseRevision: res.data.revision },
        );
        return pushError(id, resend);
      }
      attempts.delete(id);
      const after = await platform.projects.updateCloud(id, (s) =>
        s.cloud
          ? {
              ...s.cloud,
              baseRevision: res.data.revision,
              lastSyncedAt: new Date(now()).toISOString(),
              // Edits that landed while the request was in flight are still unsynced.
              dirtySinceSync: resend || s.cloud.changeSeq !== sentSeq,
            }
          : undefined,
      );
      if (after?.cloud?.dirtySinceSync) schedule(id, debounceMs, { phase: "pending" });
      else setStatus(id, IDLE);
      return;
    }
    await pushError(id, res.error);
  }

  async function pushError(id: string, error: ApiError): Promise<void> {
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
    setStatus(id, { phase: "error", message: pushFailure(error) });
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
        reportError(error, "sync");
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

  /** Link a local project to a cloud project just created from it, then send its files. */
  async function linkNew(
    id: string,
    remote: RemoteProject,
    sentUpdatedAt: string | undefined,
    sent: RuneDocument,
  ): Promise<void> {
    ledger.setTenant(remote.id, remote.org_id);
    const hasFiles = Object.values(sent.assets).some((a) => "storage" in a);
    await platform.projects.updateCloud(id, (s) =>
      s.cloud
        ? undefined
        : // Edited while uploading, or files still to send: stay dirty.
          link(remote.id, remote.revision, hasFiles || s.updatedAt !== sentUpdatedAt),
    );
    if (hasFiles) await push(id);
    else void notifyLocalChange(id);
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
    await linkNew(id, res.data, before?.updatedAt, local.data);
    return { ok: true, data: { remoteId: res.data.id } };
  }

  /** Put a local project into a workspace: create it there, or move its personal cloud copy. */
  async function uploadToWorkspace(
    id: string,
    orgId: string,
    workspaceId: string,
  ): Promise<SyncResult<{ remoteId: string }>> {
    const before = await platform.projects.getSummary(id);
    if (!before) return { ok: false, message: "This project no longer exists locally." };
    if (before.cloud) {
      // Everything, files included, has to be in the personal copy before it moves.
      await push(id);
      const synced = (await platform.projects.getSummary(id))?.cloud;
      if (!synced || synced.dirtySinceSync || synced.conflict) {
        const message = statuses.get(id)?.message ?? "Sync this project before moving it.";
        return { ok: false, message };
      }
      const moved = await moveRemote(synced.remoteId, orgId, workspaceId);
      return moved.ok ? { ok: true, data: { remoteId: synced.remoteId } } : moved;
    }
    const local = await readLocal(id);
    if (!local.ok) return local;
    const res = await api.projects.createInWorkspace(orgId, {
      name: local.data.meta.name,
      kind: local.data.meta.kind,
      workspace_id: workspaceId,
      document: asBody(local.data),
    });
    if (!res.ok) return { ok: false, message: errorMessage(res.error) };
    await linkNew(id, res.data, before.updatedAt, local.data);
    return { ok: true, data: { remoteId: res.data.id } };
  }

  /** Move a personal cloud project that may not be on this device into a workspace. */
  async function moveRemote(
    remoteId: string,
    orgId: string,
    workspaceId: string,
  ): Promise<SyncResult> {
    const res = await api.projects.move(remoteId, workspaceId);
    if (!res.ok) return { ok: false, message: errorMessage(res.error) };
    ledger.setTenant(remoteId, res.data.org_id ?? orgId);
    return { ok: true, data: undefined };
  }

  const findLinked = async (remoteId: string) =>
    (await platform.projects.list()).find((p) => p.cloud?.remoteId === remoteId);

  /** Fetch and validate a cloud project and its files, without storing the document yet. */
  async function fetchRemote(
    remoteId: string,
  ): Promise<SyncResult<{ remote: RemoteProject; doc: RuneDocument; missing: number }>> {
    const res = await api.projects.get(remoteId);
    if (!res.ok) return { ok: false, message: describeApiError(res.error) };
    const valid = validateRemote(res.data.name, res.data.document);
    if (!valid.ok) return valid;
    ledger.setTenant(remoteId, res.data.org_id);
    const files = await assets.pull(remoteId, valid.data);
    if (!files.ok) {
      const why = describeApiError(files.error);
      return {
        ok: false,
        message: `The files of "${res.data.name}" could not be downloaded. ${why}`,
      };
    }
    return { ok: true, data: { remote: res.data, doc: valid.data, missing: files.missing } };
  }

  /** Keeps downloaded files from being collected before the document that names them is stored. */
  async function holding<T>(run: () => Promise<T>): Promise<T> {
    const release = platform.blobs.holdForEditor();
    try {
      return await run();
    } finally {
      release();
    }
  }

  /**
   * Make a cloud project available locally. An existing linked copy is reused, and brought up to
   * date first when it has no local changes.
   */
  async function download(
    remoteId: string,
  ): Promise<SyncResult<{ localId: string; missing: number }>> {
    const existing = await findLinked(remoteId);
    if (existing) {
      // Best effort: offline still opens the copy on this device.
      await refreshIfNewer(existing.id);
      return { ok: true, data: { localId: existing.id, missing: 0 } };
    }
    return holding(async () => {
      const fetched = await fetchRemote(remoteId);
      if (!fetched.ok) return fetched;
      const { remote, missing } = fetched.data;
      const taken = await platform.projects.getSummary(fetched.data.doc.id);
      const doc: RuneDocument = taken
        ? { ...fetched.data.doc, id: createId("d") }
        : fetched.data.doc;
      await platform.projects.put(doc, { cloud: link(remoteId, remote.revision) });
      return { ok: true as const, data: { localId: doc.id, missing } };
    });
  }

  /**
   * A detached copy for someone who may only view: it never syncs back. The copy is reused until
   * the cloud project changes; then a new one is made, so local edits are never overwritten.
   */
  async function downloadCopy(
    remoteId: string,
    previous?: { localId: string; revision: number },
  ): Promise<SyncResult<{ localId: string; revision: number; missing: number }>> {
    return holding(async () => {
      const fetched = await fetchRemote(remoteId);
      if (!fetched.ok) return fetched;
      const { remote, missing } = fetched.data;
      const { revision } = remote;
      if (
        previous?.revision === revision &&
        (await platform.projects.getSummary(previous.localId))
      ) {
        return { ok: true as const, data: { localId: previous.localId, revision, missing } };
      }
      const name = `${fetched.data.doc.meta.name.slice(0, 185)} (view copy)`;
      const renamed = commit(fetched.data.doc, [{ type: "meta.update", params: { name } }], {
        actor: "user",
      });
      if (!renamed.ok) return { ok: false as const, message: renamed.error.message };
      const doc = { ...renamed.doc, id: createId("d") };
      await platform.projects.put(doc);
      return { ok: true as const, data: { localId: doc.id, revision, missing } };
    });
  }

  const isClean = (c: CloudLink | undefined): c is CloudLink =>
    Boolean(c && !c.dirtySinceSync && !c.conflict);

  /** Bring a linked project with no local changes up to the cloud's version. */
  async function refreshIfNewer(id: string, knownRevision?: number): Promise<SyncResult<boolean>> {
    const cloud = (await platform.projects.getSummary(id))?.cloud;
    if (!isClean(cloud) || !api.isSignedIn() || running.has(id)) return { ok: true, data: false };
    if (knownRevision !== undefined && knownRevision <= cloud.baseRevision)
      return { ok: true, data: false };
    return holding(async () => {
      const fetched = await fetchRemote(cloud.remoteId);
      if (!fetched.ok) return fetched;
      const { remote, doc } = fetched.data;
      if (remote.revision <= cloud.baseRevision) return { ok: true as const, data: false };
      let written = false;
      await whileNoEditor(async () => {
        const current = (await platform.projects.getSummary(id))?.cloud;
        // Edited while we were downloading: leave it, the next push reports the conflict.
        if (!isClean(current) || current.changeSeq !== cloud.changeSeq) return;
        await platform.projects.put(
          { ...doc, id },
          { cloud: link(cloud.remoteId, remote.revision) },
        );
        written = true;
      });
      return { ok: true as const, data: written };
    });
  }

  /** Refresh every untouched linked project the cloud has moved past. Returns how many changed. */
  async function refreshClean(): Promise<number> {
    if (!api.isSignedIn()) return 0;
    const local = (await platform.projects.list()).filter((p) => isClean(p.cloud));
    if (local.length === 0) return 0;
    const personal = await api.projects.list();
    if (!personal.ok) return 0;
    const summaries: RemoteProjectSummary[] = [...personal.data];
    if (local.some((p) => !summaries.some((r) => r.id === p.cloud?.remoteId))) {
      const orgs = await api.orgIds();
      for (const orgId of orgs.ok ? orgs.data : []) {
        const page = await api.projects.listInOrg(orgId);
        if (page.ok) summaries.push(...page.data);
      }
    }
    let changed = 0;
    for (const p of local) {
      const remote = summaries.find((r) => r.id === p.cloud?.remoteId);
      if (!remote) continue;
      const r = await refreshIfNewer(p.id, remote.revision);
      if (r.ok && r.data) changed++;
    }
    if (changed > 0) for (const l of listeners) l();
    return changed;
  }

  /** Delete the cloud project. A copy on this device is kept and becomes local only. */
  async function deleteCloudCopy(remoteId: string): Promise<SyncResult> {
    const res = await api.projects.remove(remoteId);
    if (!res.ok && res.error.kind !== "not_found")
      return { ok: false, message: errorMessage(res.error) };
    const local = await findLinked(remoteId);
    if (local) {
      clearTimer(local.id);
      await platform.projects.updateCloud(local.id, () => null);
      statuses.delete(local.id);
      for (const l of listeners) l();
    }
    return { ok: true, data: undefined };
  }

  /** Replace the local copy with the cloud's current version and clear the conflict. */
  async function adoptCloudVersion(id: string): Promise<SyncResult> {
    const cloud = (await platform.projects.getSummary(id))?.cloud;
    if (!cloud) return { ok: false, message: "This project isn't linked to the cloud." };
    return holding(async () => {
      const fetched = await fetchRemote(cloud.remoteId);
      if (!fetched.ok) return fetched;
      clearTimer(id);
      await platform.projects.put(
        { ...fetched.data.doc, id },
        { cloud: link(cloud.remoteId, fetched.data.remote.revision) },
      );
      setStatus(id, IDLE);
      return { ok: true as const, data: undefined };
    });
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
    return holding(async () => {
      const theirs = await fetchRemote(cloud.remoteId);
      if (!theirs.ok) return theirs;
      const { remote, doc } = theirs.data;

      const copyName = `${mine.data.meta.name} (my changes)`.slice(0, 200);
      const renamed = commit(mine.data, [{ type: "meta.update", params: { name: copyName } }], {
        actor: "user",
      });
      if (!renamed.ok) return { ok: false as const, message: renamed.error.message };
      const copy: RuneDocument = { ...renamed.doc, id: createId("d") };

      const body = { name: copyName, kind: copy.meta.kind, document: asBody(copy) };
      // Beside the original when it is a workspace project and we may still write there.
      let created =
        remote.org_id && remote.workspace_id
          ? await api.projects.createInWorkspace(remote.org_id, {
              ...body,
              workspace_id: remote.workspace_id,
            })
          : await api.projects.create(body);
      if (!created.ok && created.error.kind === "forbidden")
        created = await api.projects.create(body);
      if (!created.ok) return { ok: false as const, message: describeApiError(created.error) };
      // Mine is safe locally before the original is overwritten.
      await platform.projects.put(copy);
      const stored = await platform.projects.getSummary(copy.id);
      await linkNew(copy.id, created.data, stored?.updatedAt, copy);
      clearTimer(id);
      await platform.projects.put({ ...doc, id }, { cloud: link(cloud.remoteId, remote.revision) });
      setStatus(id, IDLE);
      return { ok: true as const, data: { copyId: copy.id } };
    });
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
    /** Footage and sound of a project that the cloud copy does not have, and why. */
    async localOnlyFiles(id: string): Promise<LocalOnlyFile[]> {
      const remoteId = (await platform.projects.getSummary(id))?.cloud?.remoteId;
      const local = await readLocal(id);
      if (!remoteId || !local.ok) return [];
      const reasons = ledger.localOnly(remoteId);
      return Object.values(local.data.assets).flatMap((asset) => {
        const file = assetFiles(asset).find((f) => f.large && reasons[f.sha256]);
        const reason = file && reasons[file.sha256];
        return reason ? [{ assetId: asset.id, name: asset.name, reason }] : [];
      });
    },
    /** Push now (skips the debounce). */
    pushNow: push,
    upload,
    uploadToWorkspace,
    moveRemote,
    download,
    downloadCopy,
    refreshIfNewer,
    refreshClean,
    deleteCloudCopy,
    /** The server already holds this file for `tenant` (it came from that library). */
    knowFile: (tenant: string, sha256: string) => ledger.know(tenant, sha256),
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
