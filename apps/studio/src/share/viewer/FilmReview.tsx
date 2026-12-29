/**
 * What a round shows: its films, each with the comments on it, and the design. Used by the team
 * and by the client's page, so both see the same.
 */
import { type ReactNode, useEffect, useState } from "react";
import { type FilmMark, FilmViewer } from "./FilmViewer.tsx";
import type { FilmSpot } from "./moments.ts";
import { type PlaySource, usePlayAddress } from "./play.ts";
import { type Comment, type Place, threads } from "./Threads.tsx";

export interface Film {
  id: string;
  composition_id: string;
  name: string;
  fps: number;
  duration_ms: number;
  subtitles: string;
  round: number;
}

const DESIGN = "design";

export function FilmReview({
  films,
  round,
  source,
  comments,
  activeId,
  onSelect,
  draft,
  onMark,
  design = true,
  children,
}: {
  films: Film[];
  round: number;
  /** Must stay the same object while the page is open. */
  source: PlaySource;
  comments: Comment[];
  activeId: string | null;
  onSelect: (id: string) => void;
  draft: Place | null;
  onMark?: ((spot: FilmSpot) => void) | undefined;
  /** False when only films are to be watched. */
  design?: boolean;
  /** The design of this round. */
  children: ReactNode;
}) {
  const own = films.filter((f) => f.round === round);
  const [shown, setShown] = useState(own[0]?.id ?? DESIGN);
  const [compared, setCompared] = useState("");
  const film = own.find((f) => f.id === shown);
  const earlier = films.filter(
    (f) => f.round !== round && f.composition_id === film?.composition_id,
  );
  const other = earlier.find((f) => f.id === compared);
  const file = usePlayAddress(film?.id, source);
  const otherFile = usePlayAddress(other?.id, source);

  // A comment chosen in the list opens what it is about.
  const active = comments.find((c) => c.id === activeId);
  const about = active
    ? (own.find((f) => f.composition_id === active.composition_id)?.id ??
      (active.page_id ? DESIGN : undefined))
    : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only another comment changes the view
  useEffect(() => {
    if (about) setShown(about);
  }, [activeId, about]);

  if (own.length === 0) return children;
  const marks: FilmMark[] = threads(comments).flatMap(({ root, number }) =>
    root.start_ms !== null && root.composition_id === film?.composition_id
      ? [
          {
            id: root.id,
            label: number,
            start_ms: root.start_ms,
            end_ms: root.end_ms,
            resolved: root.resolved,
          },
        ]
      : [],
  );
  const drafted =
    draft && "start_ms" in draft && draft.composition_id === film?.composition_id ? draft : null;
  return (
    <div className="fr">
      <div className="fr-bar">
        <fieldset className="fr-tabs" aria-label="What to look at">
          {[...own, ...(design ? [{ id: DESIGN, name: "Design" }] : [])].map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={f.id === (film?.id ?? DESIGN)}
              onClick={() => setShown(f.id)}
            >
              {f.name}
            </button>
          ))}
        </fieldset>
        {film && earlier.length ? (
          <select
            aria-label="Compare with"
            value={other?.id ?? ""}
            onChange={(e) => setCompared(e.target.value)}
          >
            <option value="">Compare…</option>
            {earlier.map((f) => (
              <option key={f.id} value={f.id}>
                With round {f.round}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {film ? (
        file.found?.url ? (
          <FilmViewer
            key={film.id}
            url={file.found.url}
            onStale={file.renew}
            label={film.name}
            fps={film.fps}
            durationMs={film.duration_ms}
            subtitles={film.subtitles}
            other={
              other && otherFile.found?.url
                ? { url: otherFile.found.url, label: `Round ${other.round}`, own: `Round ${round}` }
                : null
            }
            marks={marks}
            activeId={activeId}
            onSelect={onSelect}
            draft={drafted}
            onMark={
              onMark && ((m) => onMark({ ...m, composition_id: film.composition_id as string }))
            }
          />
        ) : (
          <p role={file.found ? "alert" : "status"}>
            {!file.found
              ? "Loading the film…"
              : file.found.tooLarge
                ? "This film is too large to play here. Open the review in a browser."
                : "This film couldn't be loaded. Reload the page."}
          </p>
        )
      ) : (
        children
      )}
    </div>
  );
}
