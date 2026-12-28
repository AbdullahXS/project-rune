/** Choose a project, what was approved and which formats; make the files and upload them. */
import { outputPages, type RuneDocument } from "@rune/document";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { DeliveryDetail } from "../../api/production.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import { keys, production, unwrap, useAction, useOrgProjects } from "../query.ts";
import { Check, Notice, Select } from "../ui.tsx";

const FORMATS = [
  { value: "png", label: "PNG images" },
  { value: "jpeg", label: "JPEG images" },
  { value: "webp", label: "WebP images" },
  { value: "svg", label: "SVG vectors" },
  { value: "pdf", label: "PDF" },
  { value: "website", label: "Website (.zip)" },
  { value: "react", label: "React source (.zip)" },
] as const;
type Format = (typeof FORMATS)[number]["value"];

export default function AddFiles({ org, delivery }: { org: Org; delivery: DeliveryDetail }) {
  const client = useQueryClient();
  const projects = useOrgProjects(org.id);
  const options = (projects.data ?? []).filter((p) => p.workspace_id === delivery.workspace_id);
  const [projectId, setProjectId] = useState("");
  const [format, setFormat] = useState<Format>("png");
  const [scales, setScales] = useState([1]);
  const [left, setLeft] = useState<string[]>([]);
  const [doc, setDoc] = useState<RuneDocument | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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
  const raster = format === "png" || format === "jpeg" || format === "webp";
  const paged = raster || format === "svg" || format === "pdf";

  const choose = async (id: string) => {
    setProjectId(id);
    setDoc(null);
    setError(null);
    setLeft([]);
    if (!id) return;
    setProgress("Reading the project…");
    try {
      const { loadProject } = await import("./render.ts");
      setDoc(await loadProject(id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "The project couldn't be read.");
    }
    setProgress(null);
  };

  const pageIds = doc ? outputPages(doc).filter((id) => !left.includes(id)) : [];

  const add = async () => {
    if (!doc) return;
    setError(null);
    try {
      const { jobsOf, renderFile } = await import("./render.ts");
      const plan = { format, pageIds, scales };
      const jobs = jobsOf(plan);
      for (const [index, job] of jobs.entries()) {
        const label = `File ${index + 1} of ${jobs.length}`;
        setProgress(`${label}: drawing…`);
        const made = await renderFile(doc, plan, job);
        const r = await production.deliveries.addItem(
          org.id,
          delivery.id,
          made.file,
          {
            name: made.name,
            project_id: projectId,
            review_id: review?.id ?? null,
            width: made.width,
            height: made.height,
            page_id: job.pageId || null,
            scale: job.pageId ? job.scale : null,
            export: format,
          },
          {
            onProgress: (part) => setProgress(`${label}: uploading ${Math.round(part * 100)}%`),
          },
        );
        if (!r.ok) throw new Error(`${made.name}: ${errorMessage(r.error)}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "The files couldn't be made.");
    }
    setProgress(null);
    await client.invalidateQueries({ queryKey: keys.org(org.id) });
  };

  return (
    <div className="bz-form bz-wideform">
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Select
        label="Project"
        value={projectId}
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
                  | { format?: Format; scales?: number[] }
                  | undefined;
                if (config?.format) setFormat(config.format);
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
            onChange={(v) => setFormat(v as Format)}
            options={[...FORMATS]}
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
          <div className="bz-row">
            <Button
              variant="primary"
              isDisabled={
                progress !== null ||
                (paged && pageIds.length === 0) ||
                (raster && scales.length === 0)
              }
              onPress={() => void add()}
            >
              Add
            </Button>
          </div>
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
        <p className="hint" role="status">
          {progress}
        </p>
      ) : null}
    </div>
  );
}
