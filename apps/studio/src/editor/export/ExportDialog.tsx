import { languagesOf, outputPages } from "@rune/document";
import { Download } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { saveExport } from "../../exports/save.ts";
import { viewportWidth } from "../../store/editor-store.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { languageName } from "../languages/names.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { ExportCheck } from "./ExportCheck.tsx";
import { FormatList } from "./FormatList.tsx";
import { Check } from "./fields.tsx";
import { buildExport, type ExportOutcome } from "./formats.ts";
import { PrintPanel } from "./PrintPanel.tsx";
import {
  type ExportPreset,
  keepAddress,
  keptAddress,
  loadPresets,
  removePreset,
  savePreset,
} from "./presets.ts";
import { DEFAULT_PRINT } from "./print-settings.ts";
import { SettingsPanel } from "./SettingsPanel.tsx";
import {
  defaultSettings,
  type ExportFormat,
  type ExportSettings,
  FORMATS,
  holdsLanguages,
  isRaster,
  makesSite,
  parseRange,
  quickExports,
  siteAddress,
  suitedTo,
  usesPages,
  writable,
} from "./settings.ts";
import { ownInks } from "./spots.ts";
import { useProfile } from "./use-profile.ts";
import "./export.css";

type Run =
  | { state: "idle" }
  | { state: "working"; done: number; total: number; label: string; saving: boolean }
  | { state: "sized"; outcome: ExportOutcome }
  | { state: "done"; outcome: ExportOutcome }
  | { state: "failed"; message: string };

const toggle = <T,>(list: T[], value: T) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

export const fileSize = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 ** 2
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / 1024 ** 2).toFixed(1)} MB`;

/** Formats that need frames of a fixed size. */
const FRAMES_ONLY: ExportFormat[] = ["svg"];

export function ExportDialog({
  onClose,
  pages: only,
}: {
  onClose: () => void;
  /** Pages to start with, as pictures, instead of the usual choice. */
  pages?: readonly string[];
}) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const activePageId = useEditor((s) => s.activePageId);
  const selection = useEditor((s) => s.selected);
  const languages = languagesOf(doc);
  const [settings, setSettings] = useState<ExportSettings>(() => {
    const usual = {
      ...defaultSettings(doc, activePageId),
      languages: [store.getState().lang ?? doc.meta.lang],
      address: keptAddress(doc.id),
    };
    return only ? { ...usual, format: "png", scales: [1], pageIds: [...only] } : usual;
  });
  const [run, setRun] = useState<Run>({ state: "idle" });
  const [presets, setPresets] = useState<ExportPreset[]>(loadPresets);
  const [presetName, setPresetName] = useState("");
  const { profile, error: profileError, load } = useProfile();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const set = (patch: Partial<ExportSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setRun({ state: "idle" });
  };
  const { format } = settings;
  const paged = usesPages(format);
  const order = outputPages(doc);
  const frameless = !order.some((id) => doc.pages[id]?.artboard);
  const pages = order.flatMap((id) => {
    const page = doc.pages[id];
    return page && (!FRAMES_ONLY.includes(format) || page.artboard) ? [page] : [];
  });
  const cropped = isRaster(format) || format === "sprite" || format === "icons";
  const selectionOnly = cropped && settings.selectionOnly && selection.length > 0;
  const range = settings.range?.trim() ?? "";
  const ranged = range ? parseRange(range, order.length) : null;
  const chosen = selectionOnly
    ? [activePageId]
    : ranged
      ? ranged.map((i) => order[i]!)
      : settings.pageIds.filter((id) => pages.some((p) => p.id === id));
  const custom = Boolean(settings.width || settings.height);
  const spoken = (settings.languages ?? []).filter((l) => languages.includes(l));
  const chosenKey = chosen.join();
  // The check looks at what will be exported; the same object as long as that stays the same.
  const checked = useMemo(
    () => ({
      ...settings,
      range: undefined,
      selectionOnly,
      pageIds: chosenKey ? chosenKey.split(",") : [],
    }),
    [settings, selectionOnly, chosenKey],
  );
  const mute = !holdsLanguages(format) && spoken.length === 0;
  const blocked = mute
    ? "Choose at least one language."
    : makesSite(settings) && siteAddress(settings.address ?? "") === null
      ? "Write the address of the site as https://example.com."
      : !paged
        ? null
        : format === "svg" && pages.length === 0
          ? "SVG export works for artboards. This project has none; choose an image format instead."
          : range && !ranged
            ? "Write the pages as 1-3, 5."
            : chosen.length === 0
              ? "Choose at least one page."
              : isRaster(format) && !custom && settings.scales.length === 0
                ? "Choose at least one size."
                : null;
  const working = run.state === "working";
  const noun = doc.meta.kind === "website" ? "page" : "frame";
  const one = ["pdf", "print", "pptx", "contact", "icons", "sprite"].includes(format);
  const each = one
    ? 1
    : isRaster(format) && !custom
      ? chosen.length * settings.scales.length
      : chosen.length;
  const count = each * Math.max(1, spoken.length);
  const summary = blocked
    ? blocked
    : run.state === "sized"
      ? fileSize(run.outcome.blob.size)
      : !paged || format === "email"
        ? ""
        : `${count} ${count === 1 ? "file" : "files"}${count > 1 || settings.also?.length ? " in a ZIP" : ""}`;

  const save = async (outcome: ExportOutcome) => {
    await saveExport(outcome.blob, outcome.fileName, outcome.from);
  };

  /** Builds the files; `saving` false only works out how large they are. */
  const start = async (saving: boolean) => {
    if (saving && run.state === "sized") {
      await save(run.outcome);
      setRun({ state: "done", outcome: run.outcome });
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setRun({ state: "working", done: 0, total: 1, label: "", saving });
    try {
      if (makesSite(settings)) keepAddress(doc.id, settings.address);
      await store.getState().flush();
      const outcome = await buildExport(
        store.getState().doc,
        { ...settings, range: undefined, pageIds: chosen, selectionOnly },
        {
          selection,
          signal: abort.signal,
          profile: profile?.bytes,
          onProgress: (done, total, label) =>
            setRun({ state: "working", done, total, label, saving }),
        },
      );
      abort.signal.throwIfAborted();
      if (saving) await save(outcome);
      setRun({ state: saving ? "done" : "sized", outcome });
    } catch (error) {
      if (abort.signal.aborted) return setRun({ state: "idle" });
      reportError(error, "export");
      setRun({
        state: "failed",
        message: error instanceof Error ? error.message : "Export failed.",
      });
    }
  };

  const loadProfile = (file: File | null) => {
    setRun({ state: "idle" });
    return load(file);
  };

  const close = () => {
    controller.current?.abort();
    onClose();
  };
  const print = settings.print ?? DEFAULT_PRINT;
  const firstFrame = doc.pages[chosen[0] ?? ""]?.artboard;

  return (
    <Dialog title="Export" isOpen onOpenChange={(open) => !open && close()} wide>
      <div className="xp">
        <div className="xp-body">
          <fieldset className="xp-quick" disabled={working}>
            <legend className="sr-only">Quick export</legend>
            {quickExports(doc).map((quick) => (
              <button
                key={quick.id}
                type="button"
                title={quick.hint}
                onClick={() => set(quick.settings)}
              >
                {quick.label}
              </button>
            ))}
            {presets.map((preset) => (
              <span key={preset.name} className="xp-preset">
                <button
                  type="button"
                  onClick={() =>
                    set({ also: [], range: "", ...preset.settings, selectionOnly: false })
                  }
                >
                  {preset.name}
                </button>
                <button
                  type="button"
                  className="xp-remove"
                  aria-label={`Delete saved setting ${preset.name}`}
                  onClick={() => setPresets(removePreset(preset.name))}
                >
                  ×
                </button>
              </span>
            ))}
          </fieldset>

          <div className="xp-columns">
            <FormatList
              value={format}
              suited={suitedTo(doc)}
              available={(f) => writable(f) && (f !== "svg" || !frameless || format === f)}
              disabled={working}
              onChange={(f) =>
                set({ format: f, also: (settings.also ?? []).filter((a) => a !== f) })
              }
            />

            <fieldset className="xp-options" disabled={working}>
              <legend className="sr-only">Settings</legend>
              {paged && pages.length > 0 ? (
                <fieldset className="xp-group" disabled={selectionOnly}>
                  <legend>{noun === "page" ? "Pages" : "Frames"}</legend>
                  {pages.length > 1 ? (
                    <>
                      <label>
                        <input
                          type="checkbox"
                          checked={chosen.length === pages.length}
                          disabled={Boolean(range)}
                          onChange={(e) =>
                            set({ pageIds: e.target.checked ? pages.map((p) => p.id) : [] })
                          }
                        />
                        <strong>All {noun}s</strong>
                      </label>
                      <label>
                        Range
                        <input
                          className="input xp-number"
                          placeholder="1-3, 5"
                          value={settings.range ?? ""}
                          onChange={(e) => set({ range: e.target.value })}
                        />
                      </label>
                    </>
                  ) : null}
                  <div className="xp-pages">
                    {pages.map((page) => (
                      <label key={page.id}>
                        <input
                          type="checkbox"
                          checked={chosen.includes(page.id)}
                          disabled={Boolean(range)}
                          onChange={() => set({ pageIds: toggle(chosen, page.id) })}
                        />
                        {page.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : null}

              {languages.length > 1 && !holdsLanguages(format) ? (
                <fieldset className="xp-group">
                  <legend>Languages</legend>
                  {languages.map((lang) => (
                    <Check
                      key={lang}
                      label={languageName(lang)}
                      checked={spoken.includes(lang)}
                      onChange={() => set({ languages: toggle(spoken, lang) })}
                    />
                  ))}
                </fieldset>
              ) : null}

              <SettingsPanel settings={settings} selected={selection.length} onChange={set} />

              {format === "print" ? (
                <PrintPanel
                  print={print}
                  page={firstFrame}
                  profileName={profile?.name ?? null}
                  profileError={profileError}
                  inks={ownInks(doc, chosen).map((ink) => ink.name)}
                  onChange={(patch) => set({ print: { ...print, ...patch } })}
                  onProfile={(file) => void loadProfile(file)}
                />
              ) : null}
              {format === "email" ? (
                <p className="xp-note">
                  Tables and inline styles, 600 px wide at most, with pictures in their own folder.
                  Background pictures, gradients and shadows are left out.
                </p>
              ) : null}
              {format === "rune" ? (
                <p className="xp-note">
                  Everything, to reopen in Rune. Holds whole pictures, also what was cropped off,
                  and where photos were taken.
                </p>
              ) : null}

              <details className="xp-more">
                <summary>Also export as</summary>
                <div className="xp-group">
                  {FORMATS.filter((f) => f.id !== format && writable(f.id)).map((f) => (
                    <Check
                      key={f.id}
                      label={`and ${f.label}`}
                      checked={(settings.also ?? []).includes(f.id)}
                      onChange={() => set({ also: toggle(settings.also ?? [], f.id) })}
                    />
                  ))}
                </div>
              </details>

              {paged ? (
                <details className="xp-more">
                  <summary>Advanced</summary>
                  <label className="xp-field">
                    Web page width
                    <select
                      className="input"
                      value={settings.viewportWidth}
                      onChange={(e) => set({ viewportWidth: Number(e.target.value) })}
                    >
                      {(["desktop", "tablet", "mobile"] as const).map((v) => (
                        <option key={v} value={viewportWidth(doc, v)}>
                          {`${{ desktop: "Desktop", tablet: "Tablet", mobile: "Phone" }[v]} (${viewportWidth(doc, v)})`}
                        </option>
                      ))}
                    </select>
                  </label>
                  {isRaster(format) || format === "svg" ? (
                    <label className="xp-field">
                      File names
                      <input
                        className="input"
                        value={settings.pattern}
                        title="{project} {page} {n} {scale} {width} {height} {format} {date}; a slash makes a folder"
                        onChange={(e) => set({ pattern: e.target.value })}
                      />
                    </label>
                  ) : null}
                </details>
              ) : null}

              <details className="xp-more">
                <summary>Save settings</summary>
                <div className="xp-row">
                  <label className="xp-field xp-grow">
                    Name
                    <input
                      className="input"
                      maxLength={60}
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      placeholder="e.g. Social pack"
                    />
                  </label>
                  <Button
                    isDisabled={!presetName.trim()}
                    onPress={() => {
                      setPresets(savePreset(presetName.trim(), settings));
                      setPresetName("");
                    }}
                  >
                    Save
                  </Button>
                </div>
              </details>
            </fieldset>
          </div>

          {(run.state === "idle" || run.state === "sized") && !blocked ? (
            <ExportCheck
              settings={checked}
              profile={profile?.bytes}
              onChange={set}
              onLeave={close}
            />
          ) : null}
          {run.state === "working" ? (
            <div className="xp-status" role="status">
              <progress max={run.total} value={run.done} />
              <span>
                {run.saving ? "Exporting" : "Working out the size of"} {run.label}…
              </span>
            </div>
          ) : null}
          {run.state === "failed" ? (
            <p className="field-error" role="alert">
              {run.message}
            </p>
          ) : null}
          {run.state === "done" ? <Outcome outcome={run.outcome} onSave={save} /> : null}
        </div>

        <div className="xp-footer">
          <output className="xp-summary">{summary}</output>
          {working ? (
            <Button onPress={() => controller.current?.abort()}>Cancel export</Button>
          ) : (
            <>
              <Button onPress={close}>Close</Button>
              <Button isDisabled={Boolean(blocked)} onPress={() => void start(false)}>
                Check size
              </Button>
            </>
          )}
          <Button
            variant="primary"
            isDisabled={working || Boolean(blocked)}
            onPress={() => void start(true)}
          >
            <Download size={14} aria-hidden /> Export file
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function Outcome({
  outcome,
  onSave,
}: {
  outcome: ExportOutcome;
  onSave: (o: ExportOutcome) => Promise<void>;
}) {
  return (
    <div className="xp-status" role="status">
      <p>
        <strong>{outcome.fileName}</strong> is ready ({outcome.files.length}{" "}
        {outcome.files.length === 1 ? "file" : "files"}, {fileSize(outcome.blob.size)}).
      </p>
      {outcome.problems.length > 0 ? (
        <>
          <p className="field-error">Check these before publishing:</p>
          <ul>
            {outcome.problems.map((p) => (
              <li key={p.file + p.message}>
                {p.file}: {p.message}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {outcome.warnings.length > 0 ? (
        <>
          <p>Notes:</p>
          <ul>
            {outcome.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </>
      ) : null}
      {outcome.files.length > 1 ? (
        <details>
          <summary>Files</summary>
          <ul>
            {outcome.files.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </details>
      ) : null}
      <Button onPress={() => void onSave(outcome)}>Save again</Button>
    </div>
  );
}
