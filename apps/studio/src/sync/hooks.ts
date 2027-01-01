import { useEffect, useSyncExternalStore } from "react";
import { useStore } from "zustand";
import { api, type SessionState } from "../api/client.ts";
import type { SyncStatus } from "./engine.ts";
import { getSyncEngine } from "./instance.ts";
import { live } from "./live.ts";

export function useSession(): SessionState {
  return useStore(api.session);
}

export function useSyncStatus(projectId: string): SyncStatus {
  const engine = getSyncEngine();
  return useSyncExternalStore(engine.subscribe, () => engine.getStatus(projectId));
}

/** Changes when a project was linked to the server: whoever shows the link reads it again. */
export function useLinks(): number {
  const engine = getSyncEngine();
  return useSyncExternalStore(engine.subscribe, engine.links);
}

/**
 * Mount once: restore the session, and push waiting edits on sign-in / when the browser is back
 * online. `on`: there is somewhere to ask; until then no request is made at all.
 */
export function useSyncLifecycle(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const engine = getSyncEngine();
    void api.restore();
    let wasSignedIn = false;
    let refreshedAt = 0;
    /** Send what is waiting, then pick up newer cloud copies of untouched projects. */
    const catchUp = async () => {
      if (!api.isSignedIn()) return;
      refreshedAt = Date.now();
      await engine.resumeAll();
      await engine.refreshClean();
    };
    const unsubscribe = api.session.subscribe((s) => {
      const signedIn = s.status === "signedIn";
      if (signedIn && !wasSignedIn) {
        void catchUp();
        live.start();
      }
      if (!signedIn) live.stop();
      wasSignedIn = signedIn;
    });
    if (api.isSignedIn()) live.start();
    // A project saved elsewhere reaches its untouched copy here without waiting.
    let pulling: ReturnType<typeof setTimeout> | undefined;
    const stopHearing = live.subscribe((e) => {
      if (e.topic !== "project") return;
      clearTimeout(pulling);
      pulling = setTimeout(() => void engine.refreshClean(), 1000);
    });
    const onOnline = () => void catchUp();
    // Coming back to the tab, at most once a minute.
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - refreshedAt > 60_000)
        void catchUp();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      unsubscribe();
      stopHearing();
      clearTimeout(pulling);
      live.stop();
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [on]);
}
