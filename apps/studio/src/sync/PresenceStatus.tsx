/** In the editor's top bar: who else is here, and whether the cloud copy has moved on. */
import { useCallback, useEffect, useState } from "react";
import { useReopenEditor } from "../editor/reopen-context.tsx";
import { useEditor } from "../editor/store-context.tsx";
import { getPlatform } from "../platform/index.ts";
import { Button } from "../ui/primitives.tsx";
import { useSession, useSyncStatus } from "./hooks.ts";
import { getSyncEngine } from "./instance.ts";
import { live } from "./live.ts";
import { alsoOn, listNames, usePresence } from "./presence.ts";
import "./presence.css";

function useCloudCopy(projectId: string) {
  const status = useSyncStatus(projectId);
  const [copy, setCopy] = useState<{ remoteId: string; revision: number; clean: boolean }>();
  const read = useCallback(
    () =>
      getPlatform()
        .projects.getSummary(projectId)
        .then((s) =>
          setCopy(
            s?.cloud && {
              remoteId: s.cloud.remoteId,
              revision: s.cloud.baseRevision,
              clean: !s.cloud.dirtySinceSync && !s.cloud.conflict,
            },
          ),
        ),
    [projectId],
  );
  // Each change of the sync state may have changed the link.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `status` is that change
  useEffect(() => void read(), [read, status]);
  return { copy, read };
}

export function PresenceStatus({ projectId, unsaved }: { projectId: string; unsaved: boolean }) {
  const signedIn = useSession().status === "signedIn";
  const pageId = useEditor((s) => s.activePageId);
  const { copy, read } = useCloudCopy(projectId);
  const remoteId = signedIn ? (copy?.remoteId ?? null) : null;
  const people = usePresence(remoteId, pageId);
  const [newest, setNewest] = useState(0);
  const reopen = useReopenEditor();

  useEffect(() => {
    if (!remoteId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = live.subscribe((e) => {
      if (e.topic !== "project" || e.object_id !== remoteId || !e.revision) return;
      const revision = e.revision;
      // My own save is announced too, and may be heard before its answer.
      clearTimeout(timer);
      timer = setTimeout(() => void read().then(() => setNewest(revision)), 3000);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [remoteId, read]);

  if (!remoteId) return null;
  const clash = alsoOn(people, pageId);
  const names = people.map((p) => p.name);
  const moved = copy && newest > copy.revision;
  return (
    <>
      {clash.length ? (
        <span className="presence" data-state="warning" role="status" title={clash.join(", ")}>
          {listNames(clash)} {clash.length === 1 ? "is" : "are"} on this page
        </span>
      ) : names.length ? (
        <span className="presence" role="status" title={names.join(", ")}>
          {listNames(names)} here
        </span>
      ) : null}
      {moved ? (
        <>
          <span className="presence" data-state="warning" role="status">
            Changed in the cloud
          </span>
          {copy.clean && !unsaved ? (
            <Button
              variant="ghost"
              onPress={() =>
                void getSyncEngine()
                  .adoptCloudVersion(projectId)
                  .then((r) => r.ok && reopen())
              }
            >
              Update
            </Button>
          ) : null}
        </>
      ) : null}
    </>
  );
}
