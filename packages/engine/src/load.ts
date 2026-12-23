/** Decides when the interface should do less, from the device and from how long it was blocked. */

export interface Device {
  /** GB, rounded and capped at 8 by browsers. */
  memory?: number | undefined;
  cores?: number | undefined;
}

export const isSmallDevice = ({ memory = 8, cores = 8 }: Device) => memory <= 2 || cores <= 2;

export interface LoadWatch {
  /** One blocked stretch of the main thread. Returns true once the device is clearly struggling. */
  add(start: number, duration: number): boolean;
}

/**
 * Struggling means blocked for a quarter of the last `window` ms, twice in separate windows: one
 * heavy export or a slow start is not a reason to change the interface.
 */
export function createLoadWatch({ window = 10_000, share = 0.25, windows = 2 } = {}): LoadWatch {
  let tasks: { start: number; duration: number }[] = [];
  let strained = 0;
  return {
    add(start, duration) {
      if (strained >= windows) return true;
      tasks = [...tasks.filter((t) => t.start > start - window), { start, duration }];
      if (tasks.reduce((sum, t) => sum + t.duration, 0) >= window * share) {
        strained++;
        tasks = [];
      }
      return strained >= windows;
    },
  };
}
