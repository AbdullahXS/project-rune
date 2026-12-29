import {
  assetFiles,
  type Clash,
  commit,
  createId,
  loadDocument,
  mergeDocuments,
  ROLES,
  type Role,
  type RuneDocument,
  sameValue,
} from "@rune/document";
import type { Api, RemoteProject, RemoteProjectSummary, RemoteVersion } from "../api/client.ts";
import { type ApiError, conflictRevision } from "../api/errors.ts";
import { errorMessage } from "../api/messages.ts";
import { reportError } from "../engine/errors.ts";
import type { CloudLink, PlatformAdapter, ProjectSummary } from "../platform/types.ts";
import {
  type AssetLedger,
  createAssetLedger,
  createAssetSync,
  type LocalOnlyReason,
} from "./assets.ts";
import { whileNotOpen } from "./editor-lock.ts";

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
   * Runs `write` only while no editor has the project open, so a refresh can never be
   * overwritten by an editor still holding the older document. Returns false when skipped.
   */
  whileNoEditor?: (write: () => Promise<void>, id: string) => Promise<boolean>;
}

export type SyncResult<T = undefined> = { ok: true; data: T } | { ok: false; message: string };

const IDLE: SyncStatus = { phase: "idle" };

/** The version the cloud and this device last had in common, by project: two people's changes are
 * told apart by it. The one the project here still stands on is kept as long as it does. */
const BASES = "cloud-bases";
/** Somebody is drawing or typing: their changes come in when they pause. */
const BUSY_MS = 1500;

/** In whose name something is stored, and only while `when` agrees. */
interface Writer {
  by: string;
  when(stored: ProjectSummary | undefined): boolean;
}

/** An editor that has a project open in this window. */
export interface OpenEditor {
  /** In the middle of a drag or of typing on the canvas. */
  busy(): boolean;
  /**
   * Puts another design in the place of the open one, made from what is open at that moment, and
   * stores it with `store`. `make` returns null to leave everything as it is.
   */
  takeIn(
    make: (mine: RuneDocument) => RuneDocument | null,
    store: (doc: RuneDocument, writer?: Writer) => Promise<boolean>,
  ): Promise<boolean>;
}

/** What came in from others, for the person to read. */
export interface TakenIn {
  /** Changes each time, so that the same words can be said twice. */
  at: number;
  clashes: Clash[];
}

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
  if (error.code === "rules_kept") return `${error.message} Your changes stay on this device.`;
  if (error.kind === "forbidden")
    return "You can only view this project now. Your changes stay on this device.";
  if (error.kind === "too_large" || error.code === "document_too_large")
    return describeApiError(error);
  return errorMessage(error);
}

/** Of an answer of the server: null in a personal project. */
const roleIn = (answer: { role?: string | null }): Role | null =>
  ROLES.find((r) => r === answer.role) ?? null;
/** A project just created in an organisation says nothing about it; then what is known stays. */
const withRole = (answer: { role?: string | null; org_id?: string | null }) =>
  answer.role || answer.org_id === null ? { role: roleIn(answer) } : {};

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
  const whileNoEditor = options.whileNoEditor ?? whileNotOpen;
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
  const editors = new Map<string, OpenEditor>();
  /** The newest revision the cloud is known to have. */
  const newest = new Map<string, number>();
  const taken = new Map<string, TakenIn>();
  let disposed = false;

  let links = 0;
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

  const link = (remote: RemoteProject, dirty = false): CloudLink => ({
    remoteId: remote.id,
    baseRevision: remote.revision,
    ...withRole(remote),
    lastSyncedAt: new Date(now()).toISOString(),
    dirtySinceSync: dirty,
    changeSeq: 0,
  });

  async function readLocal(id: string): Promise<SyncResult<RuneDocument>> {
    const raw = await platform.projects.get(id);
    if (raw === undefined) return { ok: false, message: "This project no longer exists locally." };
    const loaded = loadDocument(raw);
    if (!loaded.ok) {
      const newer = loaded.reason === "too-new";
      return {
        ok: false,
        message: newer ? loaded.message : `The local project is damaged: ${loaded.message}`,
      };
    }
    return { ok: true, data: loaded.doc };
  }

  /** Validate a document that came from the server before it goes anywhere near storage. */
  function validateRemote(name: string, raw: unknown): SyncResult<RuneDocument> {
    const loaded = loadDocument(raw);
    if (!loaded.ok && loaded.reason === "too-new") {
      return { ok: false, message: `The cloud copy of "${name}": ${loaded.message}` };
    }
    if (!loaded.ok) {
      return {
        ok: false,
        message: `The cloud copy of "${name}" isn't a valid Rune document (${loaded.message}), so it was not downloaded.`,
      };
    }
    return { ok: true, data: loaded.doc };
  }

  /** `sent`: what was on its way on top of `revision`, for when the answer never came. */
  type Base = { revision: number; doc: RuneDocument; sent?: true };
  const bases = async (id: string): Promise<Base[]> => {
    const stored = await platform.records.get(BASES, id);
    return Array.isArray(stored) ? (stored as Base[]) : [];
  };
  /** Without it the project still syncs; a conflict then has to be settled by hand. */
  async function remember(
    id: string,
    revision: number,
    doc: RuneDocument,
    sent?: true,
  ): Promise<void> {
    try {
      const now = (await platform.projects.getSummary(id))?.cloud?.baseRevision;
      const kept = (await bases(id)).filter(
        (b) => b.revision === now && (b.revision !== revision || b.sent !== sent),
      );
      const next: Base = { revision, doc: { ...doc, id }, ...(sent && { sent }) };
      await platform.records.put(BASES, id, [next, ...kept]);
    } catch (error) {
      reportError(error, "sync base");
    }
  }
  const forgetSent = async (id: string) => {
    const all = await bases(id);
    if (all.some((b) => b.sent)) {
      await platform.records.put(
        BASES,
        id,
        all.filter((b) => !b.sent),
      );
    }
  };
  const isSentOn = (revision: number) => (b: Base) => b.sent === true && b.revision === revision;
  /**
   * What this device and the cloud had in common before `theirs`. When a save was sent whose answer
   * never came and all of it is in `theirs`, then that save is it: my own work is not somebody's.
   */
  async function baseOf(
    id: string,
    revision: number,
    theirs: RuneDocument,
  ): Promise<RuneDocument | undefined> {
    const all = await bases(id);
    const read = (found: Base | undefined) => {
      const loaded = found && loadDocument(found.doc);
      return loaded?.ok ? loaded.doc : undefined;
    };
    const base = read(all.find((b) => b.revision === revision && !b.sent));
    const sent = base && read(all.find(isSentOn(revision)));
    if (!sent) return base;
    const through = mergeDocuments(base, theirs, sent);
    return through.ok && sameValue(through.doc, theirs) ? sent : base;
  }

  /**
   * Puts what others changed in the cloud into the project here (ADR-0036), whether an editor of
   * this window has it open or nobody. `later`: not now. `refused`: the person has to choose.
   * `unreadable`: one of the two cannot be read, by this version at least; nothing is touched.
   */
  async function takeIn(
    id: string,
    cloud: CloudLink,
  ): Promise<
    | { done: "in" | "later" | "refused"; why?: string }
    | { done: "unreadable"; why: string }
    | { error: ApiError }
  > {
    const editor = editors.get(id);
    if (editor?.busy()) return { done: "later" };
    // Open in another window, which takes it in: nothing would be stored, so nothing is loaded.
    if (!editor && !(await whileNoEditor(async () => {}, id))) return { done: "later" };
    return holding(async () => {
      const res = await api.projects.get(cloud.remoteId);
      if (!res.ok) return { error: res.error };
      const remote = res.data;
      if (remote.revision <= cloud.baseRevision) {
        newest.delete(id);
        // So what was sent did not arrive.
        await forgetSent(id);
        return { done: "in" as const };
      }
      const valid = validateRemote(remote.name, remote.document);
      if (!valid.ok) return { done: "unreadable" as const, why: valid.message };
      const theirs: RuneDocument = { ...valid.data, id };
      ledger.setTenant(remote.id, remote.org_id);
      const base = await baseOf(id, cloud.baseRevision, theirs);
      const local = await readLocal(id);
      if (!local.ok) return { done: "unreadable" as const, why: local.message };
      // Files of both: afterwards the design names those of the server.
      for (const doc of [theirs, assets.rewrite(cloud.remoteId, local.data)]) {
        const files = await assets.pull(cloud.remoteId, doc);
        if (!files.ok) return { error: files.error };
      }
      let why: string | undefined;
      let clashes: Clash[] = [];
      let refused = false;
      const make = (mine: RuneDocument, dirty: boolean): RuneDocument | null => {
        if (!base) {
          refused = dirty || !sameValue(mine, local.data);
          return refused ? null : theirs;
        }
        const merged = mergeDocuments(base, theirs, assets.rewrite(cloud.remoteId, mine), {
          role: roleIn(remote) ?? cloud.role ?? undefined,
        });
        if (!merged.ok) {
          why = merged.message;
          refused = true;
          return null;
        }
        clashes = merged.clashes;
        return merged.doc;
      };
      await remember(id, remote.revision, theirs);
      const store = (doc: RuneDocument, writer?: Writer) =>
        platform.projects.put(doc, {
          cloud: link(remote, doc !== theirs),
          ...(writer && { by: writer.by }),
          when: (stored) =>
            stored?.cloud?.baseRevision === cloud.baseRevision &&
            !stored.cloud.conflict &&
            (!writer || writer.when(stored)),
        });
      const dirty = async () =>
        (await platform.projects.getSummary(id))?.cloud?.dirtySinceSync !== false;
      let stored = false;
      let tried = true;
      if (editor) {
        const unsent = await dirty();
        // Loading took a while: somebody may have begun to draw or to type since.
        stored = await editor.takeIn((mine) => (editor.busy() ? null : make(mine, unsent)), store);
      } else {
        tried = await whileNoEditor(async () => {
          const now = await readLocal(id);
          const doc = now.ok ? make(now.data, await dirty()) : null;
          stored = doc !== null && (await store(doc));
        }, id);
      }
      if (refused) return { done: "refused" as const, ...(why !== undefined && { why }) };
      // Open in another window, which takes it in, or changed by one meanwhile.
      if (!tried || !stored) return { done: "later" as const };
      if (clashes.length > 0) {
        // Where both set the same value mine is in the design now; theirs is in the history.
        await platform.versions
          .add(theirs, { reason: "auto" })
          .catch((error) => reportError(error, "version"));
      }
      newest.delete(id);
      taken.set(id, { at: now(), clashes });
      for (const l of listeners) l();
      return { done: "in" as const };
    });
  }

  /** Takes in what is newer in the cloud. True when the push may go on. */
  async function catchUp(id: string, cloud: CloudLink): Promise<boolean> {
    const r = await takeIn(id, cloud);
    if ("error" in r) {
      await pushError(id, r.error);
      return false;
    }
    if (r.done === "in") return true;
    if (r.done === "later") {
      schedule(id, BUSY_MS, { phase: "pending" });
      return false;
    }
    newest.delete(id);
    if (r.done === "unreadable") setStatus(id, { phase: "error", message: r.why });
    else if (cloud.dirtySinceSync || editors.has(id)) await conflict(id, r.why);
    return false;
  }

  async function conflict(id: string, message = "The cloud copy changed."): Promise<void> {
    await platform.projects.updateCloud(id, (s) => s.cloud && { ...s.cloud, conflict: true });
    clearTimer(id);
    setStatus(id, { phase: "conflict", message });
  }

  /** The cloud has this revision by now; what is new comes into the project here. */
  async function news(id: string, revision: number): Promise<void> {
    newest.set(id, Math.max(revision, newest.get(id) ?? 0));
    await push(id);
  }

  const asBody = (doc: RuneDocument) => doc as unknown as Record<string, unknown>;

  async function pushOnce(id: string): Promise<void> {
    const summary = await platform.projects.getSummary(id);
    const cloud = summary?.cloud;
    if (!cloud) return setStatus(id, IDLE);
    if (cloud.conflict) return setStatus(id, { phase: "conflict" });
    if ((newest.get(id) ?? 0) > cloud.baseRevision && api.isSignedIn()) {
      if (!(await catchUp(id, cloud))) return;
      return pushOnce(id);
    }
    if (!cloud.dirtySinceSync) {
      attempts.delete(id);
      return setStatus(id, IDLE);
    }
    if (!api.isSignedIn()) return setStatus(id, { phase: "signed-out" });
    if ((await bases(id)).some(isSentOn(cloud.baseRevision))) {
      // An earlier save may have arrived although its answer did not: look first.
      newest.set(id, cloud.baseRevision + 1);
      if (!(await catchUp(id, cloud))) return;
      return pushOnce(id);
    }

    const local = await readLocal(id);
    if (!local.ok) return setStatus(id, { phase: "error", message: local.message });

    setStatus(id, { phase: "syncing" });
    const sentSeq = cloud.changeSeq;
    // Files first: a document must never reach the cloud naming files that are not there.
    const prepared = await assets.push(cloud.remoteId, local.data);
    if (!prepared.ok) return pushError(id, prepared.error);
    await remember(id, cloud.baseRevision, prepared.document, true);
    const res = await api.projects.putDocument(cloud.remoteId, {
      baseRevision: cloud.baseRevision,
      document: asBody(prepared.document),
    });

    if (res.ok) {
      await remember(id, res.data.revision, prepared.document);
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
        await platform.projects.updateCloud(id, (s) =>
          s.cloud?.baseRevision === cloud.baseRevision
            ? { ...s.cloud, baseRevision: res.data.revision }
            : undefined,
        );
        return pushError(id, resend);
      }
      attempts.delete(id);
      const after = await platform.projects.updateCloud(id, (s) =>
        // Another tab may have taken this very save in already, with changes of its own on top.
        s.cloud?.baseRevision === cloud.baseRevision
          ? {
              ...s.cloud,
              baseRevision: res.data.revision,
              ...withRole(res.data),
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
    // A plain no: nothing was stored. After a conflict it may have been, by an earlier try.
    const { kind, status } = res.error;
    if (status >= 400 && status < 500 && kind !== "conflict") await forgetSent(id);
    // The cloud was set back, say from a backup of the server: nothing newer will ever come in.
    const current = kind === "conflict" ? conflictRevision(res.error) : undefined;
    if (current !== undefined && current < cloud.baseRevision)
      return conflict(id, "The cloud has an older version than this device.");
    await pushError(id, res.error);
  }

  async function pushError(id: string, error: ApiError): Promise<void> {
    if (error.kind === "conflict") {
      // Somebody was faster: their changes come in first, then mine go out on top of them.
      const cloud = (await platform.projects.getSummary(id))?.cloud;
      if (!cloud) return setStatus(id, IDLE);
      newest.set(id, conflictRevision(error) ?? cloud.baseRevision + 1);
      return pushOnce(id);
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

  /** What this person may change in a project of an organisation, where it is not known yet. */
  async function learnRole(id: string): Promise<void> {
    const cloud = (await platform.projects.getSummary(id))?.cloud;
    if (!cloud || cloud.role !== undefined || !api.isSignedIn()) return;
    const res = await api.projects.get(cloud.remoteId);
    if (!res.ok) return;
    const role = roleIn(res.data);
    await platform.projects.updateCloud(id, (s) => s.cloud && { ...s.cloud, role });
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
    await remember(id, remote.revision, sent);
    await platform.projects.updateCloud(id, (s) =>
      s.cloud
        ? undefined
        : // Edited while uploading, or files still to send: stay dirty.
          link(remote, hasFiles || s.updatedAt !== sentUpdatedAt),
    );
    links++;
    for (const l of listeners) l();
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

  const remoteIdOf = async (id: string): Promise<string | undefined> =>
    api.isSignedIn() ? (await platform.projects.getSummary(id))?.cloud?.remoteId : undefined;
  const NO_CLOUD = { ok: false as const, message: "Sign in to see the versions in the cloud." };

  /** Earlier versions of a project on the server, by everyone who works on it. Newest first. */
  async function cloudVersions(id: string): Promise<SyncResult<RemoteVersion[]>> {
    const remoteId = await remoteIdOf(id);
    if (!remoteId) return NO_CLOUD;
    const res = await api.projects.versions(remoteId);
    return res.ok ? res : { ok: false, message: describeApiError(res.error) };
  }

  /** One of them, with its files on this device. */
  async function cloudVersion(id: string, versionId: string): Promise<SyncResult<RuneDocument>> {
    const remoteId = await remoteIdOf(id);
    if (!remoteId) return NO_CLOUD;
    const res = await api.projects.version(remoteId, versionId);
    if (!res.ok) return { ok: false, message: describeApiError(res.error) };
    const loaded = loadDocument(res.data.document);
    if (!loaded.ok) return { ok: false, message: `This version cannot be read. ${loaded.message}` };
    const files = await assets.pull(remoteId, loaded.doc);
    if (!files.ok) {
      const why = describeApiError(files.error);
      return { ok: false, message: `The files of this version could not be downloaded. ${why}` };
    }
    return { ok: true, data: loaded.doc };
  }

  /** Keeps the design as it is here: it is sent first, if it was not yet. */
  async function keepCloudVersion(id: string, label: string): Promise<SyncResult> {
    const remoteId = await remoteIdOf(id);
    if (!remoteId) return NO_CLOUD;
    const waiting = async () =>
      (await platform.projects.getSummary(id))?.cloud?.dirtySinceSync === true;
    await push(id);
    // The run that was under way may have begun before the last change.
    if (await waiting()) await push(id);
    if (await waiting()) {
      const { message } = statuses.get(id) ?? IDLE;
      return { ok: false, message: message ?? "Your last changes are not in the cloud yet." };
    }
    const res = await api.projects.keepVersion(remoteId, label);
    return res.ok
      ? { ok: true, data: undefined }
      : { ok: false, message: describeApiError(res.error) };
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
      await remember(doc.id, remote.revision, doc);
      await platform.projects.put(doc, { cloud: link(remote) });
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

  /** Neither changed here nor replaced since `before` was read. */
  const untouched = (before: CloudLink, c: CloudLink | undefined): boolean =>
    isClean(c) && c.changeSeq === before.changeSeq && c.baseRevision === before.baseRevision;

  /** Bring a linked project with no local changes up to the cloud's version. */
  async function refreshIfNewer(id: string, knownRevision?: number): Promise<SyncResult<boolean>> {
    const cloud = (await platform.projects.getSummary(id))?.cloud;
    if (!isClean(cloud) || !api.isSignedIn() || running.has(id)) return { ok: true, data: false };
    if (knownRevision !== undefined && knownRevision <= cloud.baseRevision)
      return { ok: true, data: false };
    // Open in an editor: nothing would be stored, so nothing is loaded either.
    if (!(await whileNoEditor(async () => {}, id))) return { ok: true, data: false };
    return holding(async () => {
      const fetched = await fetchRemote(cloud.remoteId);
      if (!fetched.ok) return fetched;
      const { remote, doc } = fetched.data;
      if (remote.revision <= cloud.baseRevision) return { ok: true as const, data: false };
      let written = false;
      await remember(id, remote.revision, doc);
      await whileNoEditor(async () => {
        // Edited while we were downloading: leave it, the next push reports the conflict.
        written = await platform.projects.put(
          { ...doc, id },
          {
            cloud: link(remote),
            when: (stored) => untouched(cloud, stored?.cloud),
          },
        );
      }, id);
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

  /**
   * Put the cloud's version in the place of the local one, also while an editor has it open: that
   * editor can no longer store its older design. False when `when` refuses what is stored now.
   */
  async function replace(
    id: string,
    remote: RemoteProject,
    doc: RuneDocument,
    when: (stored: ProjectSummary | undefined) => boolean = () => true,
  ): Promise<boolean> {
    const cloud = link(remote);
    await remember(id, remote.revision, doc);
    if (!(await platform.projects.put({ ...doc, id }, { cloud, when }))) return false;
    clearTimer(id);
    setStatus(id, IDLE);
    return true;
  }

  /**
   * Replace the local copy with the cloud's current version and clear the conflict. With `settle`,
   * which stores what the editor still holds, only an untouched copy is replaced: a change made
   * while the cloud's version was loading stays, and the next push reports the conflict.
   */
  async function adoptCloudVersion(
    id: string,
    settle?: () => Promise<boolean>,
  ): Promise<SyncResult> {
    const cloud = (await platform.projects.getSummary(id))?.cloud;
    if (!cloud) return { ok: false, message: "This project isn't linked to the cloud." };
    return holding(async () => {
      const fetched = await fetchRemote(cloud.remoteId);
      if (!fetched.ok) return fetched;
      const { remote, doc } = fetched.data;
      const done = settle
        ? (await settle()) &&
          (await replace(id, remote, doc, (stored) => untouched(cloud, stored?.cloud)))
        : await replace(id, remote, doc);
      return done
        ? { ok: true as const, data: undefined }
        : { ok: false as const, message: "This project was changed here meanwhile." };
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
      // What an editor stored after the copy was made goes to the history.
      let seen: CloudLink | undefined = cloud;
      while (!(await replace(id, remote, doc, (s) => s?.cloud?.changeSeq === seen?.changeSeq))) {
        seen = (await platform.projects.getSummary(id))?.cloud;
        const latest = await readLocal(id);
        if (!latest.ok) return latest;
        await platform.versions.add(latest.data, { reason: "auto" });
      }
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
    /** Counts up when a project got its copy on the server, which its status alone does not show. */
    links: () => links,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    notifyLocalChange,
    news,
    /** An editor of this window has the project open. Returns what ends that. */
    attach(id: string, editor: OpenEditor) {
      editors.set(id, editor);
      return () => {
        if (editors.get(id) === editor) editors.delete(id);
      };
    },
    /** What last came in from others; undefined when nothing did since the page loaded. */
    takenIn: (id: string) => taken.get(id),
    learnRole,
    cloudVersions,
    cloudVersion,
    keepCloudVersion,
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
