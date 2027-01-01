/**
 * Ask people to look at a project. The server freezes a copy of the cloud project, so unsynced
 * edits are not part of it. Also opened from the Studio, so it brings its own provider and styles.
 */
import { QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { localChosen } from "../../api/local.ts";
import { errorMessage } from "../../api/messages.ts";
import type { ReviewCreated } from "../../api/production.ts";
import { TextField } from "../../ui/primitives.tsx";
import { Field, IssuedLinks } from "../parts.tsx";
import { keys, production, queryClient, useMembers } from "../query.ts";
import { Check, FormDialog, Select } from "../ui.tsx";
import { parsePeople } from "../work.ts";
import { FilmPicker, FilmProgress } from "./FilmPicker.tsx";
import { makeFilms, projectParts, type Step } from "./films.ts";
import { PagePicker } from "./PagePicker.tsx";
import { makeView } from "./view/prepare.ts";
import "../business.css";

interface Props {
  org: Org;
  projectId: string;
  jobId?: string | null;
  defaultTitle: string;
  onClose: () => void;
  onStarted: (reviewId: string) => void;
}

function Form({ org, projectId, jobId, defaultTitle, onClose, onStarted }: Props) {
  const members = useMembers(org.id);
  const client = useQueryClient();
  const [title, setTitle] = useState(`${defaultTitle} review`.slice(0, 200));
  const [chosen, setChosen] = useState<string[]>([]);
  const [outside, setOutside] = useState("");
  const [due, setDue] = useState("");
  const [policy, setPolicy] = useState("all");
  const [days, setDays] = useState("14");
  const [made, setMade] = useState<ReviewCreated | null>(null);
  const { people, bad } = parsePeople(outside);
  const parts = useQuery({
    queryKey: keys.of(org.id, "parts", projectId),
    queryFn: () => projectParts(projectId),
    staleTime: 0,
  });
  const [picked, setPicked] = useState<string[] | null>(null);
  const watched = picked ?? (parts.data?.films ?? []).filter((f) => !f.inside).map((f) => f.id);
  const [looked, setLooked] = useState<string[] | null>(null);
  const pages = parts.data?.pages ?? [];
  const pageIds = looked ?? pages.map((p) => p.id);
  const [step, setStep] = useState<Step | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  if (made)
    return (
      <IssuedLinks
        links={made.links.map((l) => ({
          who: l.recipient_email,
          token: l.token,
          emailed: l.email_queued,
        }))}
        onClose={() => onStarted(made.id)}
      />
    );
  return (
    <FormDialog
      title="Start a review"
      submitLabel="Start review"
      onClose={onClose}
      stoppable
      canSubmit={
        Boolean(title.trim()) &&
        Boolean(parts.data) &&
        pageIds.length + watched.length > 0 &&
        bad.length === 0 &&
        chosen.length + people.length > 0
      }
      onSubmit={async () => {
        stop.current = new AbortController();
        const films = await makeFilms({
          orgId: org.id,
          projectId,
          filmIds: watched,
          signal: stop.current.signal,
          onStep: setStep,
        });
        if ("problem" in films) {
          setStep(null);
          return films.problem;
        }
        const view = await makeView({
          orgId: org.id,
          projectId,
          pageIds,
          signal: stop.current.signal,
          onStep: setStep,
        });
        setStep(null);
        if ("problem" in view) return view.problem;
        const r = await production.reviews.create(org.id, {
          project_id: projectId,
          job_id: jobId ?? null,
          title: title.trim(),
          policy: policy as "all" | "any",
          due_date: due || null,
          member_ids: chosen,
          external: people,
          link_expires_in_days: Number(days),
          film_ids: films.ids,
          view_id: view.id,
        });
        if (!r.ok) return errorMessage(r.error);
        await client.invalidateQueries({ queryKey: keys.org(org.id) });
        if (r.data.links.length === 0) onStarted(r.data.id);
        setMade(r.data);
        return "";
      }}
    >
      <TextField label="Title" value={title} onChange={setTitle} maxLength={200} />
      {pages.length > 1 || parts.data?.films.length ? (
        <PagePicker pages={pages} chosen={pageIds} onChange={setLooked} />
      ) : null}
      {parts.data?.films.length ? (
        <FilmPicker films={parts.data.films} chosen={watched} onChange={setPicked} />
      ) : null}
      {parts.error ? <p className="field-error">{parts.error.message}</p> : null}
      <fieldset className="bz-fieldset">
        <legend>Reviewers</legend>
        <div className="bz-checks">
          {(members.data ?? [])
            .filter((m) => m.status === "active")
            .map((m) => (
              <Check
                key={m.user_id}
                label={m.display_name || m.email}
                hint={m.role === "guest" ? "Guest" : undefined}
                checked={chosen.includes(m.user_id)}
                onChange={(on) =>
                  setChosen((c) => (on ? [...c, m.user_id] : c.filter((i) => i !== m.user_id)))
                }
              />
            ))}
        </div>
      </fieldset>
      {/* Nobody else can open a link to this computer. */}
      {localChosen() ? null : (
        <TextField
          label="Clients (Name <email>, one per line)"
          multiline
          value={outside}
          onChange={setOutside}
        />
      )}
      {bad.length ? <p className="field-error">Not an email address: {bad.join(", ")}</p> : null}
      <Select
        label="Approved when"
        value={policy}
        onChange={setPolicy}
        options={[
          { value: "all", label: "Every reviewer approves" },
          { value: "any", label: "Any one reviewer approves" },
        ]}
      />
      <Field label="Respond by" value={due} onChange={setDue} />
      {people.length ? (
        <Select
          label="Links work for"
          value={days}
          onChange={setDays}
          options={["7", "14", "30", "90"].map((d) => ({ value: d, label: `${d} days` }))}
        />
      ) : null}
      {step ? <FilmProgress step={step} /> : null}
    </FormDialog>
  );
}

export default function StartReview(props: Props) {
  return (
    <QueryClientProvider client={queryClient}>
      <Form {...props} />
    </QueryClientProvider>
  );
}
