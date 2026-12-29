import { useMemo } from "react";
import { viewedFrom } from "../business/projects/view-copies.ts";
import { useSession } from "../sync/hooks.ts";
import { useRemoteId } from "../sync/PresenceStatus.tsx";

/** The project on the server that this one belongs to, also when it was only opened to look at. */
export function useSharedId(projectId: string): string | null {
  const signedIn = useSession().status === "signedIn";
  const linked = useRemoteId(projectId);
  const viewed = useMemo(() => viewedFrom(projectId), [projectId]);
  return signedIn ? (linked ?? viewed) : null;
}
