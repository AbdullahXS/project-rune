/**
 * A film with its comments: play it, step through its frames, and mark a moment or a range.
 * Marks are buttons below the time line; the list beside the film says the same in words.
 */
import {
  type CSSProperties,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { between, clock, frameOf, lanesOf, type Moment, marksAt } from "./moments.ts";
import "./viewer.css";

export interface FilmMark extends Moment {
  id: string;
  label: number;
  resolved: boolean;
}

const Arrow = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export function FilmViewer({
  url,
  fps,
  durationMs,
  marks = [],
  activeId = null,
  onSelect,
  onMark,
  draft = null,
  label = "Film",
  subtitles = "",
  other = null,
  onStale,
}: {
  url: string;
  fps: number;
  durationMs: number;
  marks?: FilmMark[];
  activeId?: string | null;
  onSelect?: (id: string) => void;
  onMark?: ((moment: Moment) => void) | undefined;
  draft?: Moment | null;
  label?: string;
  /** WebVTT. */
  subtitles?: string;
  /** An earlier round beside this one. It follows this film, without its sound. */
  other?: { url: string; label: string; own: string } | null;
  /** The address no longer answers. Gives a new `url`, and the film goes on where it was. */
  onStale?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [from, setFrom] = useState<number | null>(null);
  const [broken, setBroken] = useState(false);
  const place = useRef({ ms: 0, playing: false, asked: false });
  const beside = useRef<HTMLVideoElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const [titled, setTitled] = useState(true);
  const [waiting, setWaiting] = useState(false);
  const [track, setTrack] = useState<string | null>(null);
  const frame = 1000 / fps;

  useEffect(() => {
    if (!subtitles) return;
    const made = URL.createObjectURL(new Blob([subtitles], { type: "text/vtt" }));
    setTrack(made);
    return () => URL.revokeObjectURL(made);
  }, [subtitles]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new track starts in its own mode
  useEffect(() => {
    const words = video.current?.textTracks[0];
    if (words) words.mode = titled ? "showing" : "hidden";
  }, [titled, track]);

  /** The film beside this one, at the same place. */
  const follow = useCallback((loose = 0) => {
    const [a, b] = [video.current, beside.current];
    if (!a || !b) return;
    const at = Math.min(a.currentTime, Number.isFinite(b.duration) ? b.duration : a.currentTime);
    if (Math.abs(b.currentTime - at) > loose) b.currentTime = at;
  }, []);

  const seek = (ms: number) => {
    const at = Math.min(durationMs - frame / 2, Math.max(0, ms));
    if (video.current) video.current.currentTime = at / 1000;
    follow();
    setNow(at);
  };

  // A comment chosen in the list brings its moment forward.
  const active = marks.find((m) => m.id === activeId);
  const start = active?.start_ms;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only another comment moves the film
  useEffect(() => {
    if (start === undefined) return;
    video.current?.pause();
    seek(start);
  }, [activeId, start]);

  // The browser reports the time four times a second; the line should move with the picture.
  useEffect(() => {
    if (!playing) return;
    let id = requestAnimationFrame(function tick() {
      if (video.current) setNow(video.current.currentTime * 1000);
      follow(0.12);
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [playing, follow]);

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => setBroken(true));
    else v.pause();
  };
  const step = (frames: number) => {
    video.current?.pause();
    // The middle of a frame: its edge belongs to either neighbour.
    seek((Math.floor(now / frame + 1e-3) + frames + 0.5) * frame);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLButtonElement && e.key === " ") return;
    if (e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return;
    const act: Record<string, () => void> = {
      " ": toggle,
      ArrowLeft: () => step(e.shiftKey ? -Math.round(fps) : -1),
      ArrowRight: () => step(e.shiftKey ? Math.round(fps) : 1),
    };
    const run = act[e.key];
    if (!run) return;
    e.preventDefault();
    run();
  };
  const mark = () => {
    video.current?.pause();
    onMark?.(between(from ?? now, now));
    setFrom(null);
  };

  const wide = () => {
    const v = video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (picture.current?.requestFullscreen) void picture.current.requestFullscreen();
    // An iPhone shows only the film itself over the whole screen.
    else v?.webkitEnterFullscreen?.();
  };

  const share = (ms: number) => `${(Math.min(ms, durationMs) / durationMs) * 100}%`;
  const lanes = lanesOf(marks, durationMs);
  const talked = new Set(marksAt(marks, now).map((m) => m.id));
  const range = draft ?? (from === null ? null : between(from, now));

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of a player, wherever the focus is in it
    <section className="fv" aria-label={label} onKeyDown={onKey}>
      <div className="fv-picture" ref={picture} data-two={other ? true : undefined}>
        {other ? (
          <figure>
            <video
              ref={beside}
              src={other.url}
              muted
              playsInline
              preload="auto"
              aria-label={other.label}
              onClick={toggle}
              onLoadedMetadata={() => follow()}
            />
            <figcaption>{other.label}</figcaption>
          </figure>
        ) : null}
        <figure>
          {/* biome-ignore lint/a11y/useMediaCaption: the film of a customer, which may have none */}
          <video
            ref={video}
            src={url}
            muted={muted}
            playsInline
            preload="auto"
            aria-label={label}
            onClick={toggle}
            onPlay={() => {
              setPlaying(true);
              void beside.current?.play().catch(() => {});
            }}
            onPause={() => {
              setPlaying(false);
              beside.current?.pause();
              follow();
            }}
            onLoadedMetadata={(e) => {
              const { ms, playing: went } = place.current;
              if (ms > 0) e.currentTarget.currentTime = ms / 1000;
              if (went) void e.currentTarget.play().catch(() => {});
            }}
            onTimeUpdate={(e) => {
              place.current = { ms: e.currentTarget.currentTime * 1000, playing, asked: false };
            }}
            onWaiting={() => setWaiting(true)}
            onCanPlay={() => setWaiting(false)}
            onError={() => {
              // Once: a film that cannot be played does not get better with another address.
              if (!onStale || place.current.asked) return setBroken(true);
              place.current.asked = true;
              onStale();
            }}
          >
            {track ? <track kind="subtitles" label="Subtitles" src={track} default /> : null}
          </video>
          {other ? <figcaption>{other.own}</figcaption> : null}
        </figure>
      </div>
      {broken ? (
        <p className="fv-problem" role="alert">
          This film doesn't play in this browser.
        </p>
      ) : null}
      <div
        className="fv-line"
        style={{ "--lanes": Math.max(0, ...lanes.map((lane) => lane + 1)) } as CSSProperties}
      >
        {marks.map((m, i) => (
          <button
            type="button"
            key={m.id}
            className="fv-mark"
            data-resolved={m.resolved || undefined}
            data-active={m.id === activeId || talked.has(m.id) || undefined}
            style={{ left: share(m.start_ms), "--lane": lanes[i] } as CSSProperties}
            aria-label={`Comment ${m.label} at ${clock(m.start_ms)}${m.resolved ? ", resolved" : ""}`}
            onClick={() => onSelect?.(m.id)}
          >
            {m.label}
          </button>
        ))}
        {[...marks, ...(range ? [{ ...range, id: "draft" }] : [])].map((m) =>
          m.end_ms === null ? null : (
            <span
              key={m.id}
              className="fv-range"
              data-draft={m.id === "draft" || undefined}
              aria-hidden
              style={{ left: share(m.start_ms), width: share(m.end_ms - m.start_ms) }}
            />
          ),
        )}
        <input
          type="range"
          aria-label="Time"
          aria-valuetext={`${clock(now)} of ${clock(durationMs)}`}
          min={0}
          max={durationMs}
          step="any"
          value={Math.min(now, durationMs)}
          onChange={(e) => seek(Number(e.target.value))}
        />
      </div>
      <div className="fv-bar">
        <button type="button" onClick={toggle}>
          {playing ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          className="fv-step"
          title="One frame back (left arrow)"
          aria-label="One frame back"
          onClick={() => step(-1)}
        >
          <Arrow d="M10 3 5 8l5 5" />
          <span>Frame back</span>
        </button>
        <button
          type="button"
          className="fv-step"
          title="One frame forward (right arrow)"
          aria-label="One frame forward"
          onClick={() => step(1)}
        >
          <span>Frame forward</span>
          <Arrow d="m6 3 5 5-5 5" />
        </button>
        <button type="button" aria-pressed={muted} onClick={() => setMuted(!muted)}>
          Mute
        </button>
        {subtitles ? (
          <button type="button" aria-pressed={titled} onClick={() => setTitled(!titled)}>
            Subtitles
          </button>
        ) : null}
        <button type="button" onClick={wide}>
          Full screen
        </button>
        <span className="fv-time">
          {clock(now)}
          <small>
            {" "}
            frame {frameOf(now, fps)} · {clock(durationMs)}
            {waiting ? " · loading" : ""}
          </small>
        </span>
        {onMark ? (
          <span className="fv-tools">
            {from === null ? (
              <button type="button" onClick={() => setFrom(now)}>
                Start a range
              </button>
            ) : (
              <button type="button" onClick={() => setFrom(null)}>
                Cancel range
              </button>
            )}
            <button type="button" className="fv-comment" onClick={mark}>
              {from === null ? `Comment at ${clock(now)}` : `Comment to ${clock(now)}`}
            </button>
          </span>
        ) : null}
      </div>
    </section>
  );
}
