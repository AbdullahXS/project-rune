/** New versions of the app. Browsers always have the newest one. */
import { createStore, useStore } from "zustand";
import { getPlatform, type PlatformAdapter } from "../platform/index.ts";

const KEY = "rune.updates";

export interface UpdateState {
  /** Looks for a new version when Rune starts. */
  auto: boolean;
  step: "idle" | "looking" | "current" | "found" | "fetching" | "failed";
  /** The newer version, once found. */
  version: string | null;
  percent: number;
}

const storedAuto = () => {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
};

export function createUpdates(source: () => PlatformAdapter["updates"]) {
  const store = createStore<UpdateState>(() => ({
    auto: storedAuto(),
    step: "idle",
    version: null,
    percent: 0,
  }));
  let started = false;
  const busy = () => ["looking", "fetching"].includes(store.getState().step);

  async function look(quiet = false) {
    const updates = source();
    if (!updates || busy()) return;
    store.setState({ step: "looking" });
    try {
      const version = await updates.check();
      store.setState({ version, step: version ? "found" : "current" });
    } catch {
      // Being offline is no news to someone who did not ask.
      store.setState({ step: quiet ? "idle" : "failed", version: null });
    }
  }

  return {
    store,
    look,
    /** Once per start of the app, and only if the person left it on. */
    async lookAtStart() {
      if (started || !store.getState().auto) return;
      started = true;
      await look(true);
    },
    setAuto(auto: boolean) {
      store.setState({ auto });
      try {
        localStorage.setItem(KEY, auto ? "on" : "off");
      } catch {
        // The choice still holds until the window closes.
      }
    },
    /** Rune closes when this succeeds and opens again as the new version, or the page of it opens. */
    async install() {
      const updates = source();
      if (!updates || !store.getState().version || busy()) return;
      store.setState({ step: "fetching", percent: 0 });
      try {
        const gone = await updates.install((percent) => store.setState({ percent }));
        if (updates.byHand || gone === false) store.setState({ step: "found" });
      } catch {
        store.setState({ step: "failed" });
      }
    },
  };
}

export const updates = createUpdates(() => getPlatform().updates);
export const useUpdates = () => useStore(updates.store);
