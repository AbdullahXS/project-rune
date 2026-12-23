import { CloudUpload } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useReopenEditor } from "../../editor/reopen-context.tsx";
import { type CloudLink, getPlatform } from "../../platform/index.ts";
import type { LocalOnlyFile } from "../../sync/engine.ts";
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
  "too-large": "too large for the cloud",
  refused: "not accepted by the cloud",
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
  const link = useCloudLink(projectId, status, tick);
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
      } else if (unsaved || link.dirtySinceSync) {
        text = "Changes not synced";
        state = "dirty";
      } else if (onlyHere.length) {
        text = `Synced, ${onlyHere.length === 1 ? "1 file" : `${onlyHere.length} files`} only on this device`;
        state = "dirty";
        details = onlyHere.map((f) => `${f.name}: ${WHY[f.reason]}`).join("\n");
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
