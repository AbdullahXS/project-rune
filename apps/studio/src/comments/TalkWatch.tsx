import { useEffect } from "react";
import { watchTalk } from "./talk.ts";
import { useSharedId } from "./use-shared.ts";

/** Listens to what is said about the open project. Shows nothing. */
export function TalkWatch({ projectId }: { projectId: string }) {
  const remoteId = useSharedId(projectId);
  useEffect(() => (remoteId ? watchTalk(remoteId) : undefined), [remoteId]);
  return null;
}
