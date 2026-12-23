/** Splitting main-thread work so no single task holds the editor up. */

export const idle = (timeout = 500): Promise<void> =>
  new Promise((resolve) => {
    if (typeof requestIdleCallback === "function")
      requestIdleCallback(() => resolve(), { timeout });
    else setTimeout(resolve, 0);
  });

/** Lets input and painting run before carrying on. */
export const breathe = (): Promise<void> =>
  new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });

/**
 * Returns a function to await between steps: it pauses once this turn has run long enough, and
 * throws when the work is no longer wanted.
 */
export function slicer(signal: AbortSignal, budget = 8) {
  let from = performance.now();
  return async () => {
    signal.throwIfAborted();
    if (performance.now() - from < budget) return;
    await breathe();
    signal.throwIfAborted();
    from = performance.now();
  };
}
