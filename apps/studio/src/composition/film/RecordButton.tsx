import { Mic, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { IconButton } from "../../ui/primitives.tsx";
import { useSession } from "../context.tsx";
import type { Recording } from "./record.ts";

/** Records a voice from the playhead on, while the film plays. */
export function RecordButton() {
  const session = useSession();
  const [state, setState] = useState<"off" | "starting" | "on">("off");
  const recording = useRef<Recording | null>(null);
  const meter = useRef<HTMLSpanElement>(null);
  const say = useCallback(
    (notice: string | null) => session.view.getState().set({ notice }),
    [session],
  );

  const stop = useCallback(async () => {
    const now = recording.current;
    recording.current = null;
    if (!now) return;
    try {
      say(await now.stop());
    } catch (error) {
      say(reportError(error, "recording").message);
    }
    setState("off");
  }, [say]);
  useEffect(() => () => void stop(), [stop]);

  const start = async () => {
    setState("starting");
    say(null);
    try {
      const { record } = await import("./record.ts");
      const begun = await record(
        session,
        (peak) => {
          if (!meter.current) return;
          // From -48 dB up; a voice at a good level fills two thirds.
          const share = Math.max(0, 1 + (20 * Math.log10(Math.max(peak, 1e-5))) / 48);
          meter.current.style.setProperty("--level", String(share));
          meter.current.dataset.loud = String(peak > 0.98);
        },
        () => void stop(),
      );
      if (typeof begun === "string") {
        say(begun);
        return setState("off");
      }
      recording.current = begun;
      setState("on");
    } catch (error) {
      say(reportError(error, "recording").message);
      setState("off");
    }
  };
  return (
    <>
      <IconButton
        icon={state === "on" ? Square : Mic}
        label={state === "on" ? "Stop recording" : "Record voice"}
        className="tl-record"
        aria-pressed={state === "on"}
        isDisabled={state === "starting"}
        onPress={() => void (state === "on" ? stop() : start())}
      />
      {state === "on" ? <span ref={meter} className="tl-level" aria-hidden="true" /> : null}
    </>
  );
}
