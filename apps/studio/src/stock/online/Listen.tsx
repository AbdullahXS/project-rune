/** Plays a sound that was found, from a copy fetched and checked like a download. One at a time. */
import { Play, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { looksLikeMedia } from "../../features/assets/sniff.ts";
import { mediaFile } from "./commons.ts";
import { getBytes } from "./net.ts";
import type { Result } from "./types.ts";

const MOST = 20 * 1024 * 1024;
let silence: (() => void) | null = null;

export const duration = (seconds: number): string => {
  const whole = Math.max(1, Math.round(seconds));
  const [h, m, s] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
};

export function Listen({ result }: { result: Result }) {
  const [state, setState] = useState<"still" | "coming" | "playing" | "failed">("still");
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const play = async () => {
    silence?.();
    const control = new AbortController();
    const audio = new Audio();
    let url: string | null = null;
    const end = () => {
      control.abort();
      audio.pause();
      if (url) URL.revokeObjectURL(url);
      if (silence === end) silence = null;
      stop.current = null;
      setState("still");
    };
    silence = end;
    stop.current = end;
    setState("coming");
    try {
      const ask = { signal: control.signal };
      const address = await mediaFile(result.id, "sound", ask, MOST);
      const bytes = await getBytes("commons", address, MOST, ask);
      if (!looksLikeMedia(bytes)) throw new Error("Not a sound");
      url = URL.createObjectURL(new Blob([bytes]));
      audio.src = url;
      audio.onended = end;
      await audio.play();
      if (!control.signal.aborted) setState("playing");
    } catch {
      if (control.signal.aborted) return;
      end();
      setState("failed");
    }
  };

  const on = state === "coming" || state === "playing";
  return (
    <button
      type="button"
      className="online-thumb online-listen"
      aria-label={`${on ? "Stop" : "Play"} ${result.name}`}
      aria-busy={state === "coming"}
      onClick={() => (on ? stop.current?.() : void play())}
    >
      {on ? <Square size={18} aria-hidden /> : <Play size={18} aria-hidden />}
      <span role="status">
        {state === "coming" ? "Loading…" : state === "failed" ? "Cannot be played" : ""}
      </span>
    </button>
  );
}
