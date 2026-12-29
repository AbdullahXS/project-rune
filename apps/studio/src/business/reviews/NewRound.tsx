/** A new round: its films and pages are made first, so that the round shows its own. */
import { useEffect, useRef, useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { ReviewCreated } from "../../api/production.ts";
import { production } from "../query.ts";
import { FormDialog } from "../ui.tsx";
import { FilmPicker, FilmProgress } from "./FilmPicker.tsx";
import { type FilmChoice, makeFilms, type Step } from "./films.ts";
import { type PageChoice, PagePicker } from "./PagePicker.tsx";
import { makeView } from "./view/prepare.ts";

export function NewRound({
  org,
  review,
  films,
  pages,
  before,
  shownPages,
  onClose,
  onMade,
}: {
  org: Org;
  review: { id: string; project_id: string; round: number };
  films: FilmChoice[];
  pages: PageChoice[];
  /** Films of the round before: the same ones are proposed. */
  before: string[];
  /** Pages the last round showed; a new page is never added without being asked for. */
  shownPages: string[] | null;
  onClose: () => void;
  onMade: (made: ReviewCreated) => void;
}) {
  const [chosen, setChosen] = useState(
    films.filter((f) => (before.length ? before.includes(f.id) : !f.inside)).map((f) => f.id),
  );
  const [pageIds, setPageIds] = useState(
    pages.filter((p) => shownPages?.includes(p.id) ?? true).map((p) => p.id),
  );
  const [step, setStep] = useState<Step | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  return (
    <FormDialog
      title={`Start round ${review.round + 1}`}
      submitLabel="Start round"
      onClose={onClose}
      stoppable
      canSubmit={chosen.length + pageIds.length > 0}
      onSubmit={async () => {
        stop.current = new AbortController();
        const made = await makeFilms({
          orgId: org.id,
          projectId: review.project_id,
          filmIds: chosen,
          signal: stop.current.signal,
          onStep: setStep,
        });
        if ("problem" in made) {
          setStep(null);
          return made.problem;
        }
        const view = await makeView({
          orgId: org.id,
          projectId: review.project_id,
          pageIds,
          signal: stop.current.signal,
          onStep: setStep,
        });
        setStep(null);
        if ("problem" in view) return view.problem;
        const r = await production.reviews.newRound(org.id, review.id, {
          film_ids: made.ids,
          view_id: view.id,
        });
        if (!r.ok) return errorMessage(r.error);
        onMade(r.data);
        return null;
      }}
    >
      {pages.length > 1 || films.length ? (
        <PagePicker pages={pages} chosen={pageIds} onChange={setPageIds} />
      ) : (
        <p className="hint">Reviewers are asked again, about the project as it is now.</p>
      )}
      {films.length ? <FilmPicker films={films} chosen={chosen} onChange={setChosen} /> : null}
      {step ? <FilmProgress step={step} /> : null}
    </FormDialog>
  );
}
