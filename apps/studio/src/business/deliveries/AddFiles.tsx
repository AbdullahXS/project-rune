/** Add files to a delivery: made here from a project, or taken from this computer. */
import { outputPages, type RuneDocument } from "@rune/document";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { DeliveryDetail } from "../../api/production.ts";
import { isRaster, usesPages } from "../../editor/export/settings.ts";
import { Button, Segmented, TextField } from "../../ui/primitives.tsx";
import { keys, production, unwrap, useAction, useOrgProjects } from "../query.ts";
import { FilmPicker } from "../reviews/FilmPicker.tsx";
import { filmsOf } from "../reviews/films.ts";
import { Check, Notice, Select } from "../ui.tsx";
import { type DeliveryFormat, formatGroups, isFilm, jobsOf, recipeOf } from "./formats.ts";
import { OwnFiles } from "./OwnFiles.tsx";
import { sendFile } from "./send.ts";

export default function AddFiles({ org, delivery }: { org: Org; delivery: DeliveryDetail }) {
  const [from, setFrom] = useState<"project" | "computer">("project");
  return (
    <div className="bz-form bz-wideform">
      <Segmented
        label="Where the files come from"
        value={from}
        onChange={setFrom}
        options={[
          { id: "project", label: "From a project" },
          { id: "computer", label: "From this computer" },
        ]}
      />
      {from === "project" ? (
        <FromProject org={org} delivery={delivery} />
      ) : (
        <OwnFiles org={org} delivery={delivery} />
      )}
    </div>
  );
}

interface Progress {
  words: string;
  done: number;
}

function FromProject({ org, delivery }: { org: Org; delivery: DeliveryDetail }) {
  const client = useQueryClient();
  const projects = useOrgProjects(org.id);
  const options = (projects.data ?? []).filter((p) => p.workspace_id === delivery.workspace_id);
  const [projectId, setProjectId] = useState("");
  const [format, setFormat] = useState<DeliveryFormat>("png");
  const [scales, setScales] = useState([1]);
  const [left, setLeft] = useState<string[]>([]);
  const [filmIds, setFilmIds] = useState<string[]>([]);
  const [doc, setDoc] = useState<RuneDocument | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const control = useRef<AbortController | null>(null);
  useEffect(() => () => control.current?.abort(), []);
  const [presetName, setPresetName] = useState("");
  const presetAction = useAction(keys.of(org.id, "presets"));
  const presets = useQuery({
    queryKey: keys.of(org.id, "presets"),
    queryFn: () => unwrap(production.presets.list(org.id)),
  });
  const approved = useQuery({
    queryKey: keys.of(org.id, "reviews", "approved", projectId),
    queryFn: () =>
      unwrap(production.reviews.list(org.id, { project_id: projectId, status: "approved" })),
    enabled: Boolean(projectId),
  });
  const review = approved.data?.items.toSorted((a, b) => b.round - a.round)[0];
  const exportPresets = (presets.data ?? []).filter((p) => p.kind === "export");
  const film = isFilm(format);
  const raster = !film && isRaster(format);
  const paged = !film && usesPages(format);
  const films = doc ? filmsOf(doc) : [];

  const choose = async (id: string) => {
    setProjectId(id);
    setDoc(null);
    setError(null);
    setLeft([]);
    if (!id) return;
    setProgress({ words: "Reading the project", done: 0 });
    try {
      const { loadProject } = await import("./render.ts");
      const found = await loadProject(id);
      const all = filmsOf(found);
      setFilmIds(all.filter((f) => !f.inside).map((f) => f.id));
      if (!all.length && isFilm(format)) setFormat("png");
      setDoc(found);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The project couldn't be read.");
    }
    setProgress(null);
  };

  const pageIds = doc ? outputPages(doc).filter((id) => !left.includes(id)) : [];
  const jobs = jobsOf({ format, pageIds, scales, filmIds });

  const add = async () => {
    if (!doc) return;
    setError(null);
    const running = new AbortController();
    control.current = running;
    const { signal } = running;
    try {
      const { renderFile } = await import("./render.ts");
      for (const [index, job] of jobs.entries()) {
        const label = `File ${index + 1} of ${jobs.length}`;
        const step = (words: string) => (done: number) =>
          signal.aborted || setProgress({ words: `${label}: ${words}`, done });
        step("making")(0);
        const made = await renderFile(doc, job, { signal, onProgress: step("making") });
        signal.throwIfAborted();
        step("uploading")(0);
        const r = await sendFile(
          org.id,
          delivery.id,
          made.file,
          {
            name: made.name.slice(0, 120),
            project_id: projectId,
            review_id: review?.id ?? null,
            width: made.width,
            height: made.height,
            ...recipeOf(job),
          },
          made.preview,
          { signal, onProgress: step("uploading") },
        );
        if (!r.ok) throw new Error(`${made.name}: ${errorMessage(r.error)}`);
      }
    } catch (e) {
      if (!signal.aborted) setError(e instanceof Error ? e.message : "The files couldn't be made.");
    }
    control.current = null;
    setProgress(null);
    await client.invalidateQueries({ queryKey: keys.org(org.id) });
  };

  return (
    <>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Select
        label="Project"
        value={projectId}
        isDisabled={progress !== null}
        onChange={(id) => void choose(id)}
        options={[
          { value: "", label: "Choose a project…" },
          ...options.map((p) => ({ value: p.id, label: p.name })),
        ]}
      />
      {projectId && approved.data ? (
        review ? (
          <p className="hint">
            Approved in round {review.round}: {review.title}
          </p>
        ) : (
          <Notice>
            This project has no approved review. Its files will be marked not approved.
          </Notice>
        )
      ) : null}
      {doc ? (
        <>
          {exportPresets.length ? (
            <Select
              label="Export preset"
              value=""
              onChange={(id) => {
                const config = exportPresets.find((p) => p.id === id)?.config as
                  | { format?: DeliveryFormat; scales?: number[] }
                  | undefined;
                if (config?.format && (films.length || !isFilm(config.format)))
                  setFormat(config.format);
                if (config?.scales?.length) setScales(config.scales);
              }}
              options={[
                { value: "", label: "Apply a preset…" },
                ...exportPresets.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          ) : null}
          <Select
            label="Format"
            value={format}
            onChange={(v) => setFormat(v as DeliveryFormat)}
            options={formatGroups(films.length > 0).flatMap((g) =>
              g.formats.map((f) => ({ ...f, group: g.label })),
            )}
          />
          {raster ? (
            <fieldset className="bz-fieldset bz-row">
              <legend>Sizes</legend>
              {[1, 2, 3].map((s) => (
                <Check
                  key={s}
                  label={`${s}x`}
                  checked={scales.includes(s)}
                  onChange={(on) =>
                    setScales((x) => (on ? [...x, s].sort() : x.filter((n) => n !== s)))
                  }
                />
              ))}
            </fieldset>
          ) : null}
          {paged ? (
            <fieldset className="bz-fieldset">
              <legend>Frames and pages</legend>
              <div className="bz-checks">
                {outputPages(doc).map((id) => (
                  <Check
                    key={id}
                    label={doc.pages[id]?.name ?? id}
                    checked={!left.includes(id)}
                    onChange={(on) => setLeft((x) => (on ? x.filter((p) => p !== id) : [...x, id]))}
                  />
                ))}
              </div>
            </fieldset>
          ) : null}
          {format === "rune" ? (
            <Notice>
              The project itself: every page, hidden layers, notes and the original pictures.
            </Notice>
          ) : null}
          {film ? <FilmPicker films={films} chosen={filmIds} onChange={setFilmIds} /> : null}
          {progress ? null : (
            <div className="bz-row">
              <Button variant="primary" isDisabled={!jobs.length} onPress={() => void add()}>
                Add
              </Button>
              <span className="hint">{jobs.length === 1 ? "1 file" : `${jobs.length} files`}</span>
            </div>
          )}
          <details className="bz-details">
            <summary>Save preset</summary>
            <div className="bz-inline">
              <TextField label="Preset name" value={presetName} onChange={setPresetName} />
              <Button
                isDisabled={!presetName.trim()}
                onPress={async () => {
                  const done = await presetAction.run(() =>
                    production.presets.create(org.id, {
                      kind: "export",
                      name: presetName.trim(),
                      config: { format, scales },
                    }),
                  );
                  if (done) setPresetName("");
                }}
              >
                Save
              </Button>
            </div>
            {presetAction.error ? <Notice tone="error">{presetAction.error}</Notice> : null}
          </details>
        </>
      ) : null}
      {progress ? (
        <div className="bz-progress" role="status">
          <span>{progress.words}</span>
          <progress aria-label={progress.words} value={progress.done} max={1} />
          {control.current ? (
            <div className="bz-row">
              <Button onPress={() => control.current?.abort()}>Stop</Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
