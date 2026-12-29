/** In the editor's top bar: who else is here. What they change comes in by itself (ADR-0036). */
import { useEffect, useState, useSyncExternalStore } from "react";
import { useEditor } from "../editor/store-context.tsx";
import { getPlatform } from "../platform/index.ts";
import { useLinks, useSession, useSyncStatus } from "./hooks.ts";
import { getSyncEngine } from "./instance.ts";
import { live } from "./live.ts";
import { alsoOn, listNames, usePresence } from "./presence.ts";
import "./presence.css";

const SAID = {
  mine: "you both changed it. Yours stays, theirs is in the history.",
  kept: "deleted by one and changed by the other. It stays.",
  both: "you both wrote other words in the same place. Both are there now.",
};
/** How long it says what two people changed at once. */
const SAID_MS = 20_000;

export function useRemoteId(projectId: string): string | null {
  const status = useSyncStatus(projectId);
  const links = useLinks();
  const [remoteId, setRemoteId] = useState<string | null>(null);
  // Each change of the sync state may have changed the link.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `status` and `links` are that change
  useEffect(() => {
    let gone = false;
    void getPlatform()
      .projects.getSummary(projectId)
      .then((s) => !gone && setRemoteId(s?.cloud?.remoteId ?? null));
    return () => {
      gone = true;
    };
  }, [projectId, status, links]);
  return remoteId;
}

/** What two people changed at the same time, for a while after it came in. */
function useClashes(projectId: string) {
  const sync = getSyncEngine();
  const taken = useSyncExternalStore(sync.subscribe, () => sync.takenIn(projectId));
  const [over, setOver] = useState<number>();
  useEffect(() => {
    if (!taken?.clashes.length) return;
    const timer = setTimeout(() => setOver(taken.at), SAID_MS);
    return () => clearTimeout(timer);
  }, [taken]);
  return taken && taken.at !== over ? taken.clashes : [];
}

export function PresenceStatus({ projectId }: { projectId: string }) {
  const signedIn = useSession().status === "signedIn";
  const pageId = useEditor((s) => s.activePageId);
  const selected = useEditor((s) => s.selected);
  const linked = useRemoteId(projectId);
  const remoteId = signedIn ? linked : null;
  const people = usePresence(remoteId, pageId, selected);
  const clashes = useClashes(projectId);

  useEffect(() => {
    if (!remoteId) return;
    const sync = getSyncEngine();
    // Whatever was missed while nobody listened.
    void sync.news(projectId, Number.POSITIVE_INFINITY);
    return live.subscribe((e) => {
      if (e.topic === "resync") void sync.news(projectId, Number.POSITIVE_INFINITY);
      if (e.topic === "project" && e.object_id === remoteId && e.revision)
        void sync.news(projectId, e.revision);
    });
  }, [projectId, remoteId]);

  if (!remoteId) return null;
  const here = alsoOn(people, pageId);
  const names = people.map((p) => p.name);
  return (
    <>
      {names.length ? (
        <span className="presence" role="status" title={names.join(", ")}>
          {here.length
            ? `${listNames(here)} ${here.length === 1 ? "is" : "are"} on this page`
            : `${listNames(names)} here`}
        </span>
      ) : null}
      {clashes.length ? (
        <span
          className="presence"
          data-state="warning"
          role="status"
          title={clashes.map((c) => `${c.name}: ${SAID[c.kind]}`).join("\n")}
        >
          Changed by two: {listNames([...new Set(clashes.map((c) => c.name))])}
        </span>
      ) : null}
    </>
  );
}
