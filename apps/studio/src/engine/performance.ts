/** Turns blur and transitions off when the device struggles or the person asks. */
import { createLoadWatch, isSmallDevice } from "@rune/engine/load";
import { engineSettings } from "./settings.ts";

export function startPerformance(root: HTMLElement = document.documentElement): () => void {
  const device = navigator as Navigator & { deviceMemory?: number };
  let strained = isSmallDevice({
    memory: device.deviceMemory,
    cores: navigator.hardwareConcurrency,
  });
  let observer: PerformanceObserver | undefined;
  const apply = () => {
    const { effects } = engineSettings.getState();
    const reduced = effects === "reduced" || (effects === "auto" && strained);
    if (reduced) root.dataset.effects = "reduced";
    else delete root.dataset.effects;
    // Nothing to watch once the answer is known.
    if (effects !== "auto" || strained) {
      observer?.disconnect();
      observer = undefined;
    } else if (
      !observer &&
      typeof PerformanceObserver !== "undefined" &&
      PerformanceObserver.supportedEntryTypes?.includes("longtask")
    ) {
      const watch = createLoadWatch();
      observer = new PerformanceObserver((list) => {
        for (const task of list.getEntries()) {
          if (!watch.add(task.startTime, task.duration)) continue;
          strained = true;
          apply();
          return;
        }
      });
      observer.observe({ type: "longtask" });
    }
  };
  apply();
  const unsubscribe = engineSettings.subscribe(apply);
  return () => {
    unsubscribe();
    observer?.disconnect();
  };
}
