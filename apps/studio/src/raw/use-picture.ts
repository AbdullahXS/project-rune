/**
 * The picture as it is shown: always the newest settings, and at most one job under way, so that
 * a slider is never behind by more than one picture.
 */
import type { Settings } from "@rune/raw";
import { useEffect, useRef, useState } from "react";
import type { Proof, RawPixels } from "./protocol.ts";
import type { RawSession } from "./session.ts";

export interface View {
  /** Full size, with this place in the middle (0 to 1 both ways); null shows the whole picture. */
  at: { u: number; v: number } | null;
  /** Pixels of the screen that there is room for. */
  width: number;
  height: number;
}
export interface Shown extends RawPixels {
  /** Settled at full size, not the quick small copy. */
  part: { x: number; y: number } | null;
}

export function usePicture(
  session: RawSession | null,
  size: { width: number; height: number } | null,
  settings: Settings,
  view: View,
  proof: Proof | null,
) {
  const [small, setSmall] = useState<RawPixels | null>(null);
  const [part, setPart] = useState<Shown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const want = useRef<(() => Promise<void>) | null>(null);
  const busy = useRef(false);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    const side = Math.min(2000, Math.max(400, Math.max(view.width, view.height)));
    want.current = async () => {
      const made = await session.preview(settings, side, "display-p3", proof);
      // Shown even when newer settings wait: during a drag that is always so.
      if (!gone.current) setSmall(made);
    };
    const run = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        while (want.current) {
          const job = want.current;
          want.current = null;
          await job();
        }
        setError(null);
      } catch (e) {
        if (!gone.current)
          setError(e instanceof Error ? e.message : "This photo could not be shown.");
      } finally {
        busy.current = false;
      }
    };
    void run();
  }, [session, settings, view.width, view.height, proof]);

  const u = view.at?.u;
  const v = view.at?.v;
  useEffect(() => {
    setPart(null);
    if (!session || !size || u === undefined || v === undefined || view.width < 8) return;
    const stop = new AbortController();
    // Full size takes about a second; it waits until the hand rests.
    const timer = setTimeout(async () => {
      const width = Math.min(size.width, view.width);
      const height = Math.min(size.height, view.height);
      const x = Math.round(Math.min(size.width - width, Math.max(0, u * size.width - width / 2)));
      const y = Math.round(
        Math.min(size.height - height, Math.max(0, v * size.height - height / 2)),
      );
      try {
        const rect = { x, y, width, height };
        const made = await session.part(settings, rect, "display-p3", proof, stop.signal);
        if (!stop.signal.aborted) setPart({ ...made, part: { x, y } });
      } catch {
        // Overtaken by a newer one, or the small copy already says what is wrong.
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [session, size, settings, u, v, view.width, view.height, proof]);
  return { small, part, error };
}
