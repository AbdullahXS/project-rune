import { useEffect, useSyncExternalStore } from "react";
import { useStore } from "zustand";
import { api, type SessionState } from "../api/client.ts";
import type { SyncStatus } from "./engine.ts";
import { getSyncEngine } from "./instance.ts";

export function useSession(): SessionState {
  return useStore(api.session);
}

export function useSyncStatus(projectId: string): SyncStatus {
  const engine = getSyncEngine();
  return useSyncExternalStore(engine.subscribe, () => engine.getStatus(projectId));
}

/** Mount once: restore the session, and push waiting edits on sign-in / when the browser is back online. */
export function useSyncLifecycle(): void {
  useEffect(() => {
    const engine = getSyncEngine();
    void api.restore();
    let wasSignedIn = false;
    const unsubscribe = api.session.subscribe((s) => {
      const signedIn = s.status === "signedIn";
      if (signedIn && !wasSignedIn) void engine.resumeAll();
      wasSignedIn = signedIn;
    });
    const onOnline = () => {
      if (api.isSignedIn()) void engine.resumeAll();
    };
    window.addEventListener("online", onOnline);
    return () => {
      unsubscribe();
      window.removeEventListener("online", onOnline);
    };
  }, []);
}
