/** Music and the sound of places, made here to the length that is needed. */
import type { AudioAsset, Composition } from "@rune/document";
import {
  MOODS,
  type MusicRequest,
  OFFERED_PIECES,
  OFFERED_PLACES,
  PIECES,
  type Piece,
  PLACES,
  type Place,
} from "@rune/generate";
import { Dices, Play, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { keep } from "../../create/place.ts";
import { run } from "../../editor/commands.ts";
import { useEditor, useEditorStore } from "../../editor/store-context.tsx";
import { reportError } from "../../engine/errors.ts";
import { importMedia } from "../../features/assets/media-import.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button, IconButton, Segmented } from "../../ui/primitives.tsx";
import { type ShelfProps, useFound } from "../shelves.tsx";
import { clock, readLength } from "./length.ts";
import { makeSound } from "./make.ts";
import type { Made, SoundRequest } from "./music.worker.ts";
import { fits, musicIn, originOf, putInFilm } from "./use.ts";
import "./music.css";

type Pace = "slower" | "written" | "faster";
type Band = "few" | "some" | "all";
const PACE: Record<Pace, number> = { slower: -0.8, written: 0, faster: 0.8 };
const BAND: Record<Band, number> = { few: 0.4, some: 0.7, all: 1 };

const describePiece = (p: Piece) => ({ name: p.name, more: `${p.note} ${p.mood} ${p.words}` });
const describePlace = (p: Place) => ({ name: p.name, more: `place ambience ${p.words}` });

const offered = PIECES.filter((p) => OFFERED_PIECES.includes(p.id));
const offeredPlaces = PLACES.filter((p) => OFFERED_PLACES.includes(p.id));

/** What is sounding, or is being made. */
interface Now {
  id: string;
  share: number;
  made?: Made;
}

export function MusicShelf({ words, say, onClose }: ShelfProps) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const comp = useEditor((s) =>
    s.compositionId
      ? (s.doc.compositions?.[s.compositionId] as Composition | undefined)
      : undefined,
  );
  const own = comp ? musicIn(doc, comp) : null;
  const length = comp?.duration;
  const [seconds, setSeconds] = useState(() => length ?? 30);
  const [typed, setTyped] = useState(() => clock(length ?? 30));
  const [pace, setPace] = useState<Pace>("written");
  const [band, setBand] = useState<Band>("all");
  // Each throw of the dice is another take of every piece.
  const [take, setTake] = useState(0);
  const [now, setNow] = useState<Now | null>(null);
  const [busy, setBusy] = useState(false);
  const work = useRef<AbortController | null>(null);
  const player = useRef<{ audio: HTMLAudioElement; url: string } | null>(null);
  const bar = useRef<HTMLSpanElement>(null);

  const silence = () => {
    player.current?.audio.pause();
    if (player.current) URL.revokeObjectURL(player.current.url);
    player.current = null;
  };
  const stop = () => {
    work.current?.abort();
    work.current = null;
    silence();
    setNow(null);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the panel closes
  useEffect(() => stop, []);
  // The line on the drawing follows the sound without drawing the panel again.
  useEffect(() => {
    if (!now?.made) return;
    let frame = 0;
    const move = () => {
      const audio = player.current?.audio;
      if (audio?.duration)
        bar.current?.style.setProperty("--at", `${audio.currentTime / audio.duration}`);
      frame = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(frame);
  }, [now?.made]);

  const ofPiece = (p: Piece): SoundRequest => ({
    music: {
      character: p.character,
      seconds,
      seed: p.seed + take * 31,
      pace: Math.max(-1, Math.min(1, (p.pace ?? 0) + PACE[pace])),
      fullness: Math.max(0.2, (p.fullness ?? 1) * BAND[band]),
    } satisfies Required<MusicRequest>,
  });
  // A place goes round, so half a minute is enough for any film.
  const ofPlace = (p: Place): SoundRequest => ({
    place: { place: p.id, seconds: 24, seed: 1 + take, loop: true },
  });

  /** Makes it, showing how far it is, and gives nothing when it was stopped or failed. */
  const make = async (id: string, request: SoundRequest): Promise<Made | null> => {
    stop();
    const control = new AbortController();
    work.current = control;
    setNow({ id, share: 0 });
    try {
      const made = await makeSound(request, {
        signal: control.signal,
        onProgress: (share) => setNow((n) => (n?.id === id ? { ...n, share } : n)),
      });
      return control.signal.aborted ? null : made;
    } catch (error) {
      if (!control.signal.aborted) {
        say(reportError(error, "make music").message);
        setNow(null);
      }
      return null;
    }
  };
  const play = async (id: string, request: SoundRequest) => {
    if (now?.id === id) return stop();
    say("");
    const made = await make(id, request);
    if (!made) return;
    const url = URL.createObjectURL(made.file);
    const audio = new Audio(url);
    audio.loop = "place" in request;
    audio.addEventListener("ended", stop);
    player.current = { audio, url };
    setNow({ id, share: 1, made });
    audio.play().catch(() => {
      say("It could not be played.");
      stop();
    });
  };

  const asset = async (name: string, request: SoundRequest, made: Made) => {
    const result = await importMedia(new File([made.file], `${name}.wav`, { type: "audio/wav" }));
    if (!result.ok) {
      say(result.message);
      return null;
    }
    return {
      ...(result.asset as AudioAsset),
      origin: "generated",
      from: originOf(request),
    } satisfies AudioAsset;
  };
  const use = async (id: string, name: string, request: SoundRequest) => {
    setBusy(true);
    try {
      const made = await make(id, request);
      const file = made && (await asset(name, request, made));
      if (!file) return;
      const film = store.getState().compositionId;
      const at = film ? store.getState().doc.compositions?.[film] : undefined;
      if (!at) {
        if (keep(store, file)) say(`${name} is in Assets`);
        return;
      }
      const { ops, replaced } = putInFilm(store.getState().doc, at as Composition, file);
      if (!run(store, ops, replaced ? "Change music" : `Add ${name}`)) return;
      if ("place" in request) say(`${name} lies under the film`);
      else onClose();
    } catch (error) {
      say(reportError(error, "use music").message);
    } finally {
      setNow(null);
      setBusy(false);
    }
  };
  const save = async (id: string, name: string, request: SoundRequest) => {
    setBusy(true);
    const made = await make(id, request);
    setNow(null);
    setBusy(false);
    if (made) await getPlatform().files.save(made.file, `${name}.wav`);
  };

  const pieces = useFound(offered, describePiece, words);
  const places = useFound(offeredPlaces, describePlace, words);
  const groups = useMemo(
    () =>
      words.length
        ? [{ title: "", items: pieces }]
        : MOODS.map((mood) => ({
            title: mood as string,
            items: pieces.filter((p) => p.mood === mood),
          })).filter((g) => g.items.length),
    [pieces, words.length],
  );
  const row = (id: string, name: string, note: string, request: SoundRequest) => {
    const on = now?.id === id;
    return (
      <li key={id} data-on={on || undefined}>
        <IconButton
          label={on ? `Stop ${name}` : `Play ${name}`}
          icon={on ? Square : Play}
          onPress={() => void play(id, request)}
          isDisabled={busy}
        />
        <span className="music-name">{name}</span>
        {on && now.made ? (
          <span className="music-wave" ref={bar} aria-hidden>
            <Wave peaks={now.made.peaks} />
          </span>
        ) : on ? (
          <progress aria-label={`Making ${name}`} value={now.share} max={1} />
        ) : (
          <span className="stock-note">{note}</span>
        )}
        <span className="music-do">
          <Button
            aria-label={`Save ${name} as WAV`}
            isDisabled={busy}
            onPress={() => void save(id, name, request)}
          >
            WAV
          </Button>
          <Button
            aria-label={comp ? `Add ${name} to the film` : `Keep ${name} in Assets`}
            isDisabled={busy}
            onPress={() => void use(id, name, request)}
          >
            {comp ? (own && "music" in request ? "Use" : "Add") : "Keep"}
          </Button>
        </span>
      </li>
    );
  };

  return (
    <div className="music">
      {own && comp && !fits(own.music.seconds, comp) ? (
        <div className="music-fit">
          <span>
            The music is {clock(own.music.seconds)} long, the film {clock(comp.duration)}
          </span>
          <Button
            variant="primary"
            isDisabled={busy}
            onPress={() =>
              void use("fit", own.asset.name, { music: { ...own.music, seconds: comp.duration } })
            }
          >
            {busy && now?.id === "fit" ? `${Math.round(now.share * 100)}%` : "Fit"}
          </Button>
        </div>
      ) : null}
      <div className="music-how">
        <label>
          <span>Length</span>
          <input
            className="input"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => {
              const next = readLength(typed) ?? seconds;
              if (next !== seconds) stop();
              setSeconds(next);
              setTyped(clock(next));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        </label>
        {length !== undefined && Math.abs(length - seconds) >= 0.1 ? (
          <Button
            onPress={() => {
              stop();
              setSeconds(length);
              setTyped(clock(length));
            }}
          >
            As the film
          </Button>
        ) : null}
        <Segmented
          label="Pace"
          value={pace}
          onChange={(v) => {
            stop();
            setPace(v);
          }}
          options={[
            { id: "slower", label: "Slower" },
            { id: "written", label: "As written" },
            { id: "faster", label: "Faster" },
          ]}
        />
        <Segmented
          label="Players"
          value={band}
          onChange={(v) => {
            stop();
            setBand(v);
          }}
          options={[
            { id: "few", label: "Few" },
            { id: "some", label: "Some" },
            { id: "all", label: "All" },
          ]}
        />
        <Button
          onPress={() => {
            stop();
            setTake(take + 1);
          }}
        >
          <Dices size={16} strokeWidth={1.5} aria-hidden />
          Another take
        </Button>
      </div>
      {groups.map((g) =>
        g.items.length ? (
          <section key={g.title} aria-label={g.title || "Music"}>
            {g.title ? <h3>{g.title}</h3> : null}
            <ul className="music-list">
              {g.items.map((p) => row(p.id, p.name, p.note, ofPiece(p)))}
            </ul>
          </section>
        ) : null,
      )}
      {places.length ? (
        <section aria-label="Places">
          <h3>Places</h3>
          <ul className="music-list">
            {places.map((p) =>
              row(`place-${p.id}`, p.name, "Goes round without a seam", ofPlace(p)),
            )}
          </ul>
        </section>
      ) : null}
      {pieces.length + places.length === 0 ? <p className="hint">Nothing by that name</p> : null}
    </div>
  );
}

function Wave({ peaks }: { peaks: number[] }) {
  const most = Math.max(0.05, ...peaks);
  const d = peaks
    .map((p, i) => {
      const h = Math.max(0.6, (p / most) * 11);
      return `M${i + 0.5} ${(12 - h).toFixed(1)}V${(12 + h).toFixed(1)}`;
    })
    .join("");
  const wave = () => (
    <svg viewBox={`0 0 ${peaks.length} 24`} preserveAspectRatio="none" aria-hidden>
      <path d={d} />
    </svg>
  );
  return (
    <>
      {wave()}
      <span>{wave()}</span>
    </>
  );
}
