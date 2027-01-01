/** "Request review" in the Studio's top bar, for projects that live in an organisation. */
import { MessageSquareText } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useStore } from "zustand";
import { api } from "../../api/client.ts";
import { createEndpoints, type Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { copyPlace } from "../../api/server.ts";
import { useEditor } from "../../editor/store-context.tsx";
import { getPlatform } from "../../platform/index.ts";
import { getSyncEngine } from "../../sync/instance.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";

const StartReview = lazy(() => import("./StartReview.tsx"));

type Ready = { org: Org; projectId: string; name: string };

/** Sync first, so reviewers see what is on screen. */
async function prepare(localId: string): Promise<Ready | string> {
  const cloud = (await getPlatform().projects.getSummary(localId))?.cloud;
  const inCloud = "Put this project in an organisation workspace first, then ask for a review.";
  if (!cloud) return inCloud;
  await getSyncEngine().pushNow(localId);
  const after = (await getPlatform().projects.getSummary(localId))?.cloud;
  if (!after || after.dirtySinceSync)
    return `The latest changes haven't reached the ${copyPlace()}. Check the sync status and try again.`;
  const remote = await api.projects.get(after.remoteId);
  if (!remote.ok) return errorMessage(remote.error);
  const orgs = await createEndpoints(api).orgs.list();
  if (!orgs.ok) return errorMessage(orgs.error);
  const org = orgs.data.find((o) => o.id === remote.data.org_id);
  return org ? { org, projectId: remote.data.id, name: remote.data.name } : inCloud;
}

export function RequestReview() {
  const signedIn = useStore(api.session, (s) => s.status === "signedIn");
  const localId = useEditor((s) => s.doc.id);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState<Ready | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!signedIn) return null;
  return (
    <>
      <Button
        isDisabled={busy}
        onPress={async () => {
          setBusy(true);
          const result = await prepare(localId);
          setBusy(false);
          if (typeof result === "string") setProblem(result);
          else setReady(result);
        }}
      >
        <MessageSquareText size={14} aria-hidden /> {busy ? "Saving…" : "Request review"}
      </Button>
      {problem ? (
        <Dialog title="Not ready for review" isOpen onOpenChange={(o) => !o && setProblem(null)}>
          <p>{problem}</p>
          <div className="dialog-actions">
            <Button onPress={() => setProblem(null)}>Close</Button>
            <a className="btn" href="#/b/">
              Open organisations
            </a>
          </div>
        </Dialog>
      ) : null}
      {ready ? (
        <Suspense fallback={null}>
          <StartReview
            org={ready.org}
            projectId={ready.projectId}
            defaultTitle={ready.name}
            onClose={() => setReady(null)}
            onStarted={(id) => {
              window.location.hash = `#/b/${ready.org.id}/reviews/${id}`;
            }}
          />
        </Suspense>
      ) : null}
    </>
  );
}
