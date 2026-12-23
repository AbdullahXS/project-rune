import { useEffect, useRef, useState } from "react";
import { getPlatform } from "../../platform/index.ts";
import { VIEWPORT_WIDTH } from "../../store/editor-store.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import {
  buildExport,
  DEFAULT_PATTERN,
  type ExportOutcome,
  type ExportSettings,
  FORMATS,
  isRaster,
  usesPages,
} from "./formats.ts";
import { type ExportPreset, loadPresets, removePreset, savePreset } from "./presets.ts";
import "./export.css";

type Run =
  | { state: "idle" }
  | { state: "working"; done: number; total: number; label: string }
  | { state: "done"; outcome: ExportOutcome }
  | { state: "failed"; message: string };

const number = (text: string) => {
  const n = Math.round(Number(text));
  return text.trim() && Number.isFinite(n) && n > 0 ? n : undefined;
};

const toggle = <T,>(list: T[], value: T) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const activePageId = useEditor((s) => s.activePageId);
  const selection = useEditor((s) => s.selected);
  const [settings, setSettings] = useState<ExportSettings>(() => ({
    format: "website",
    pageIds: [activePageId],
    scales: [1],
    viewportWidth: VIEWPORT_WIDTH.desktop,
    pattern: DEFAULT_PATTERN,
    selectionOnly: false,
  }));
  const [run, setRun] = useState<Run>({ state: "idle" });
  const [presets, setPresets] = useState<ExportPreset[]>(loadPresets);
  const [presetName, setPresetName] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const set = (patch: Partial<ExportSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setRun({ state: "idle" });
  };
  const { format } = settings;
  const raster = isRaster(format);
  const pages = doc.pageOrder.flatMap((id) => {
    const page = doc.pages[id];
    return page && (format !== "svg" || page.artboard) ? [page] : [];
  });
  const selectionOnly = raster && settings.selectionOnly && selection.length > 0;
  const chosen = selectionOnly
    ? [activePageId]
    : settings.pageIds.filter((id) => pages.some((p) => p.id === id));
  const custom = Boolean(settings.width || settings.height);
  const blocked = !usesPages(format)
    ? null
    : format === "svg" && pages.length === 0
      ? "SVG export works for artboards. This project has none; choose an image format instead."
      : chosen.length === 0
        ? "Choose at least one page."
        : raster && !custom && settings.scales.length === 0
          ? "Choose at least one size."
          : null;
  const working = run.state === "working";

  const save = async (outcome: ExportOutcome) => {
    await getPlatform().files.save(outcome.blob, outcome.fileName);
  };

  const start = async () => {
    const abort = new AbortController();
    controller.current = abort;
    setRun({ state: "working", done: 0, total: 1, label: "" });
    try {
      await store.getState().flush();
      const outcome = await buildExport(
        store.getState().doc,
        { ...settings, pageIds: chosen, selectionOnly },
        {
          selection,
          signal: abort.signal,
          onProgress: (done, total, label) => setRun({ state: "working", done, total, label }),
        },
      );
      abort.signal.throwIfAborted();
      await save(outcome);
      setRun({ state: "done", outcome });
    } catch (error) {
      if (abort.signal.aborted) return setRun({ state: "idle" });
      console.error("Export failed", error);
      setRun({
        state: "failed",
        message: error instanceof Error ? error.message : "Export failed.",
      });
    }
  };

  const close = () => {
    controller.current?.abort();
    onClose();
  };

  return (
    <Dialog title="Export" isOpen onOpenChange={(open) => !open && close()} wide>
      <div className="xp">
        {presets.length > 0 ? (
          <fieldset className="xp-group">
            <legend>Saved settings</legend>
            {presets.map((preset) => (
              <span key={preset.name} className="xp-preset">
                <Button
                  onPress={() => set({ ...preset.settings, selectionOnly: false })}
                  isDisabled={working}
                >
                  {preset.name}
                </Button>
                <Button
                  variant="ghost"
                  aria-label={`Delete saved setting ${preset.name}`}
                  onPress={() => setPresets(removePreset(preset.name))}
                >
                  ×
                </Button>
              </span>
            ))}
          </fieldset>
        ) : null}
        <fieldset className="xp-formats" disabled={working}>
          <legend>Format</legend>
          {FORMATS.map((f) => (
            <label key={f.id} className="xp-format" data-checked={format === f.id || undefined}>
              <input
                type="radio"
                name="format"
                checked={format === f.id}
                onChange={() => set({ format: f.id })}
              />
              <span>
                <strong>{f.label}</strong>
                <small>{f.hint}</small>
              </span>
            </label>
          ))}
        </fieldset>

        {usesPages(format) && pages.length > 0 ? (
          <fieldset className="xp-group" disabled={working || selectionOnly}>
            <legend>Pages</legend>
            {pages.map((page) => (
              <label key={page.id}>
                <input
                  type="checkbox"
                  checked={chosen.includes(page.id)}
                  onChange={() => set({ pageIds: toggle(settings.pageIds, page.id) })}
                />
                {page.name}
              </label>
            ))}
          </fieldset>
        ) : null}

        {raster ? (
          <fieldset className="xp-group" disabled={working}>
            <legend>Size</legend>
            {[1, 2, 3].map((scale) => (
              <label key={scale}>
                <input
                  type="checkbox"
                  disabled={custom}
                  checked={!custom && settings.scales.includes(scale)}
                  onChange={() => set({ scales: toggle(settings.scales, scale).sort() })}
                />
                {scale}x
              </label>
            ))}
            <label>
              Width
              <input
                className="input xp-number"
                inputMode="numeric"
                placeholder="auto"
                value={settings.width ?? ""}
                onChange={(e) => set({ width: number(e.target.value) })}
              />
            </label>
            <label>
              Height
              <input
                className="input xp-number"
                inputMode="numeric"
                placeholder="auto"
                value={settings.height ?? ""}
                onChange={(e) => set({ height: number(e.target.value) })}
              />
            </label>
            {selection.length > 0 ? (
              <label>
                <input
                  type="checkbox"
                  checked={settings.selectionOnly}
                  onChange={(e) => set({ selectionOnly: e.target.checked })}
                />
                Only the selected elements
              </label>
            ) : null}
          </fieldset>
        ) : null}

        {usesPages(format) ? (
          <div className="xp-row">
            <label className="xp-field">
              Screen width for web pages
              <select
                className="input"
                disabled={working}
                value={settings.viewportWidth}
                onChange={(e) => set({ viewportWidth: Number(e.target.value) })}
              >
                <option value={VIEWPORT_WIDTH.desktop}>Desktop (1440)</option>
                <option value={VIEWPORT_WIDTH.tablet}>Tablet (834)</option>
                <option value={VIEWPORT_WIDTH.mobile}>Phone (390)</option>
              </select>
            </label>
            <label className="xp-field xp-grow">
              File names
              <input
                className="input"
                disabled={working}
                value={settings.pattern}
                onChange={(e) => set({ pattern: e.target.value })}
              />
              <small>{"{project} {page} {scale} {width} {height}"}; a slash makes a folder.</small>
            </label>
          </div>
        ) : null}

        <div className="xp-row">
          <label className="xp-field xp-grow">
            Save these settings as
            <input
              className="input"
              maxLength={60}
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="e.g. Social pack"
            />
            <small>Saved on this device.</small>
          </label>
          <Button
            isDisabled={!presetName.trim()}
            onPress={() => {
              setPresets(savePreset(presetName.trim(), settings));
              setPresetName("");
            }}
          >
            Save settings
          </Button>
        </div>

        {blocked ? <p className="hint">{blocked}</p> : null}
        {run.state === "working" ? (
          <div className="xp-status" role="status">
            <progress max={run.total} value={run.done} />
            <span>Exporting {run.label}…</span>
          </div>
        ) : null}
        {run.state === "failed" ? (
          <p className="field-error" role="alert">
            {run.message}
          </p>
        ) : null}
        {run.state === "done" ? <Outcome outcome={run.outcome} onSave={save} /> : null}

        <div className="dialog-actions">
          {working ? (
            <Button onPress={() => controller.current?.abort()}>Cancel export</Button>
          ) : (
            <Button onPress={close}>Close</Button>
          )}
          <Button
            variant="primary"
            isDisabled={working || Boolean(blocked)}
            onPress={() => void start()}
          >
            Export file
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
        {outcome.files.length === 1 ? "file" : "files"}).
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
