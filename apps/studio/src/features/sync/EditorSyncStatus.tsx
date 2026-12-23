import { CloudUpload } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useReopenEditor } from "../../editor/reopen-context.tsx";
import { type CloudLink, getPlatform } from "../../platform/index.ts";
import { useSession, useSyncStatus } from "../../sync/hooks.ts";
import { getSyncEngine } from "../../sync/instance.ts";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { ConflictDialog } from "./ConflictDialog.tsx";

function useCloudLink(projectId: string, ...refreshKeys: unknown[]): CloudLink | null | undefined {
  const [link, setLink] = useState<CloudLink | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    void getPlatform()
      .projects.getSummary(projectId)
      .then((s) => !cancelled && setLink(s?.cloud ?? null));
    return () => {
      cancelled = true;
    };
  }, [projectId, ...refreshKeys]);
  return link;
}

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
  const link = useCloudLink(projectId, status, tick);
  const reopen = useReopenEditor();
  const [resolving, setResolving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const upload = useCallback(async () => {
    await flush();
    const r = await getSyncEngine().upload(projectId);
    setNotice(r.ok ? null : r.message);
    setTick((t) => t + 1);
  }, [flush, projectId]);

  if (link === undefined) return null;

  if (!link) {
    if (session.status !== "signedIn") return null;
    return (
      <>
        <IconButton icon={CloudUpload} label="Upload to cloud" onPress={() => void upload()} />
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
      } else if (unsaved || link.dirtySinceSync) {
        text = "Changes not synced";
        state = "dirty";
      } else {
        text = "Synced";
        state = "synced";
      }
  }

  return (
    <>
      <span className="sync-status" data-state={state} role="status" title={status.message}>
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
