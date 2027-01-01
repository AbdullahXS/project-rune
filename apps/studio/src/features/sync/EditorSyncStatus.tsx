import { CloudUpload } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { copyPlace, hasWorkspace } from "../../api/server.ts";
import { useReopenEditor } from "../../editor/reopen-context.tsx";
import { type CloudLink, getPlatform } from "../../platform/index.ts";
import type { LocalOnlyFile } from "../../sync/engine.ts";
import { useLinks, useSession, useSyncStatus } from "../../sync/hooks.ts";
import { getSyncEngine } from "../../sync/instance.ts";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { ConflictDialog } from "./ConflictDialog.tsx";

/** The project's cloud copy as noted on this device, and whether that was read after the last change. */
function useCloudLink(
  projectId: string,
  ...refreshKeys: unknown[]
): { link: CloudLink | null | undefined; fresh: boolean } {
  // A new object for each change, so that an answer is known to belong to it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: they say when to read again
  const asked = useMemo(() => ({}), [projectId, ...refreshKeys]);
  const [read, setRead] = useState<{ link: CloudLink | null | undefined; asked: object }>();
  useEffect(() => {
    let cancelled = false;
    void getPlatform()
      .projects.getSummary(projectId)
      .then((s) => !cancelled && setRead({ link: s?.cloud ?? null, asked }));
    return () => {
      cancelled = true;
    };
  }, [projectId, asked]);
  return { link: read?.link, fresh: read?.asked === asked };
}

/** Footage and sound the cloud copy does not have. Read again each time a sync has finished. */
function useLocalOnly(projectId: string, link: CloudLink | null | undefined): LocalOnlyFile[] {
  const [files, setFiles] = useState<LocalOnlyFile[]>([]);
  useEffect(() => {
    if (!link || link.dirtySinceSync) return;
    let cancelled = false;
    void getSyncEngine()
      .localOnlyFiles(projectId)
      .then((found) => !cancelled && setFiles(found));
    return () => {
      cancelled = true;
    };
  }, [projectId, link]);
  return files;
}

const WHY: Record<LocalOnlyFile["reason"], string> = {
  "too-large": "too large for the",
  refused: "not accepted by the",
};

/** Quiet sync status that sits next to the save status in the top bar. */
export function EditorSyncStatus({
  projectId,
  projectName,
  unsaved,
  flush,
}: {
  projectId: string;
  projectName: string;
  /** Changed since it was last stored on this device, so the cloud cannot have it either. */
  unsaved: boolean;
  flush: () => Promise<void>;
}) {
  const session = useSession();
  const status = useSyncStatus(projectId);
  const [tick, setTick] = useState(0);
  const { link, fresh } = useCloudLink(projectId, status, useLinks(), tick, unsaved);
  const onlyHere = useLocalOnly(projectId, link);
  const reopen = useReopenEditor();
  const [resolving, setResolving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const upload = useCallback(async () => {
    await flush();
    const r = await getSyncEngine().upload(projectId);
    setNotice(r.ok ? null : r.message);
    setTick((t) => t + 1);
  }, [flush, projectId]);

  if (link === undefined || !hasWorkspace()) return null;

  if (!link) {
    if (session.status !== "signedIn") return null;
    return (
      <>
        <IconButton
          icon={CloudUpload}
          label={`Upload to ${copyPlace()}`}
          onPress={() => void upload()}
        />
        {notice ? (
          <span className="sync-status" data-state="error" role="status">
            {notice}
          </span>
        ) : null}
      </>
    );
  }

  let text: string;
  let state: string;
  let details = status.message;
  switch (status.phase) {
    case "syncing":
      text = "Syncing…";
      state = "syncing";
      break;
    case "pending":
      text = "Changes not synced";
      state = "dirty";
      break;
    case "offline":
      text = "Offline, will retry";
      state = "offline";
      break;
    case "signed-out":
      text = "Sign in to sync";
      state = "dirty";
      break;
    case "conflict":
      text = "Sync conflict";
      state = "conflict";
      break;
    case "error":
      text = status.message ?? "Sync problem";
      state = "error";
      break;
    default:
      if (link.conflict) {
        text = "Sync conflict";
        state = "conflict";
      } else if (unsaved || link.dirtySinceSync || !fresh) {
        text = "Changes not synced";
        state = "dirty";
      } else if (onlyHere.length) {
        text = `Synced, ${onlyHere.length === 1 ? "1 file" : `${onlyHere.length} files`} only on this device`;
        state = "dirty";
        details = onlyHere.map((f) => `${f.name}: ${WHY[f.reason]} ${copyPlace()}`).join("\n");
      } else {
        text = "Synced";
        state = "synced";
      }
  }

  return (
    <>
      <span className="sync-status" data-state={state} role="status" title={details}>
        <span className="sync-dot" aria-hidden />
        {text}
      </span>
      {state === "conflict" ? (
        <Button variant="ghost" onPress={() => setResolving(true)}>
          Resolve
        </Button>
      ) : null}
      <ConflictDialog
        projectId={projectId}
        projectName={projectName}
        isOpen={resolving}
        onClose={() => setResolving(false)}
        onResolved={reopen}
      />
    </>
  );
}
