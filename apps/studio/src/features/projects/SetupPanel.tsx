/** Large preview of the choice, and the options that change it. */
import type { RuneDocument } from "@rune/document";
import { SIZE_GROUPS, UNITS, type Unit } from "@rune/patterns/sizes";
import type { Theme } from "@rune/patterns/theme";
import { PALETTES, TYPE_PAIRINGS } from "@rune/presets";
import { useEffect, useState } from "react";
import type { BrandKit } from "../../platform/index.ts";
import { Segmented, TextField } from "../../ui/primitives.tsx";
import { frameSize } from "./doc-html.ts";
import { FrameThumb } from "./FrameThumb.tsx";
import {
  CUSTOM,
  deviceOf,
  devicesFor,
  entryOf,
  lookOf,
  type SetupState,
  sizeIdOf,
  sizeOf,
  templateSizes,
  toggleFrame,
} from "./new-project-state.ts";

const FEW = 7;

function Swatch({
  value,
  label,
  colors,
  state,
  onPick,
}: {
  value: string;
  label: string;
  colors: readonly string[];
  state: SetupState;
  onPick: (value: string) => void;
}) {
  return (
    <label className="np-swatch" title={label}>
      <input
        type="radio"
        name="np-palette"
        aria-label={`Colours: ${label}`}
        checked={state.palette === value}
        onChange={() => onPick(value)}
      />
      <span className="np-swatch-chips" aria-hidden>
        {colors.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of colours
          <span key={i} style={{ background: c }} />
        ))}
      </span>
    </label>
  );
}

const kitColors = (kit: BrandKit) =>
  ["bg", "accent", "text"].map(
    (role) => Object.values(kit.dna.color).find((c) => c.role === role)?.value ?? "#888888",
  );

export function SetupPanel({
  state,
  setState,
  preview,
  theme,
  kits,
}: {
  state: SetupState;
  setState: (change: (s: SetupState) => SetupState) => void;
  preview: RuneDocument | null;
  theme: Theme;
  kits: readonly BrandKit[];
}) {
  const entry = entryOf(state);
  const size = sizeOf(state);
  const [shown, setShown] = useState(0);
  const [more, setMore] = useState(false);
  const [allPalettes, setAllPalettes] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new template starts at its first frame
  useEffect(() => setShown(0), [state.templateId, state.kind]);

  const set = (change: Partial<SetupState>) => setState((s) => ({ ...s, ...change }));
  const look = lookOf(entry);
  const current = preview?.pageOrder[Math.min(shown, preview.pageOrder.length - 1)];
  const sizeId = sizeIdOf(state);
  const palettes = allPalettes
    ? PALETTES
    : PALETTES.filter((p, i) => i % 4 === 0 || p.id === state.palette).slice(0, FEW + 1);
  const previewSize = preview && current ? frameSize(preview, current) : null;

  // Frames in the strip: the template's, so that left-out ones can be put back.
  const strip = entry && entry.frames.length > 1 ? entry.frames : [];
  const included = strip.filter((f) => !state.excluded.includes(f.key));

  return (
    <section className="np-setup" aria-label="Preview and options">
      <div className="np-stage" data-testid="template-stage">
        {preview && current ? (
          <FrameThumb doc={preview} pageId={current} title="Template preview" />
        ) : null}
      </div>
      <p className="np-caption" aria-live="polite">
        <strong>{entry?.name ?? "Blank"}</strong>
        {preview && current ? ` · ${preview.pages[current]?.name}` : ""}
        {previewSize && state.kind !== "website"
          ? ` · ${previewSize.width} × ${previewSize.height} px`
          : ""}
      </p>

      {strip.length > 0 ? (
        <ul
          className="np-strip"
          aria-label={state.kind === "website" ? "Pages to include" : "Screens to include"}
        >
          {strip.map((frame) => {
            const index = included.indexOf(frame);
            const pageId = index >= 0 ? preview?.pageOrder[index] : undefined;
            const on = index >= 0;
            return (
              <li key={frame.key} data-off={on ? undefined : true}>
                <button
                  type="button"
                  className="np-frame"
                  aria-label={`Preview ${frame.name}`}
                  aria-current={on && index === shown ? "true" : undefined}
                  disabled={!on}
                  onClick={() => setShown(index)}
                >
                  {preview && pageId ? <FrameThumb doc={preview} pageId={pageId} /> : null}
                </button>
                <label className="np-include">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={on && included.length === 1}
                    onChange={() => setState((s) => toggleFrame(s, frame.key))}
                  />
                  <span>{frame.name}</span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="np-options">
        {state.kind === "ui" ? (
          <label className="field">
            <span className="field-label">Device</span>
            <select
              className="input"
              value={deviceOf(state).id}
              onChange={(e) => set({ deviceId: e.target.value })}
            >
              {devicesFor(entry).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label} ({d.width} × {d.height})
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {state.kind === "graphic" ? (
          <>
            <label className="field">
              <span className="field-label">Size</span>
              <select
                className="input"
                value={sizeId}
                onChange={(e) => set({ sizeId: e.target.value })}
              >
                {entry
                  ? templateSizes(entry).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} ({p.width} × {p.height})
                      </option>
                    ))
                  : SIZE_GROUPS.map((g) => (
                      <optgroup key={g.id} label={g.label}>
                        {g.presets.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label} ({p.width} × {p.height})
                          </option>
                        ))}
                      </optgroup>
                    ))}
                {entry ? null : <option value={CUSTOM}>Custom size</option>}
              </select>
            </label>
            {!entry && sizeId === CUSTOM ? (
              <div className="np-custom">
                {(["width", "height"] as const).map((key) => (
                  <TextField
                    key={key}
                    label={key === "width" ? "Width" : "Height"}
                    value={state.custom[key]}
                    inputMode="decimal"
                    isInvalid={!size}
                    onChange={(value) =>
                      setState((s) => ({ ...s, custom: { ...s.custom, [key]: value } }))
                    }
                  />
                ))}
                <label className="field">
                  <span className="field-label">Unit</span>
                  <select
                    className="input"
                    value={state.custom.unit}
                    onChange={(e) =>
                      setState((s) => ({
                        ...s,
                        custom: { ...s.custom, unit: e.target.value as Unit },
                      }))
                    }
                  >
                    {UNITS.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </label>
              </div>
            ) : null}
            {!entry && size && size.width !== size.height ? (
              <div className="field">
                <span className="field-label">Orientation</span>
                <Segmented<"portrait" | "landscape">
                  label="Orientation"
                  value={size.width > size.height ? "landscape" : "portrait"}
                  onChange={(orientation) => set({ orientation })}
                  options={[
                    { id: "portrait", label: "Portrait" },
                    { id: "landscape", label: "Landscape" },
                  ]}
                />
              </div>
            ) : null}
            {!size ? (
              <p className="field-error" role="alert">
                Each side must work out to between 16 and 10,000 px.
              </p>
            ) : !entry ? (
              <p className="field-hint">
                {size.width} × {size.height} px. Physical sizes use 96 px per inch.
              </p>
            ) : SIZE_GROUPS.find((g) => g.id === "print")?.presets.some((p) => p.id === sizeId) ? (
              <p className="field-hint">{SIZE_GROUPS.find((g) => g.id === "print")?.note}</p>
            ) : null}
          </>
        ) : null}

        <fieldset className="np-field">
          <legend className="field-label">Colours</legend>
          <div className="np-swatches">
            <Swatch
              value=""
              label={entry ? "Template's own" : "Default"}
              colors={[look.colors.bg, look.colors.accent, look.colors.text]}
              state={state}
              onPick={(palette) => set({ palette, mode: null })}
            />
            {kits.map((kit) => (
              <Swatch
                key={kit.id}
                value={`kit:${kit.id}`}
                label={`Brand kit ${kit.name}`}
                colors={kitColors(kit)}
                state={state}
                onPick={(palette) => set({ palette, mode: null })}
              />
            ))}
            {palettes.map((p) => (
              <Swatch
                key={p.id}
                value={p.id}
                label={p.name}
                colors={[p.colors.bg, p.colors.accent, p.colors.text]}
                state={state}
                onPick={(palette) => set({ palette, mode: null })}
              />
            ))}
          </div>
          <button type="button" className="np-link" onClick={() => setAllPalettes((v) => !v)}>
            {allPalettes ? "Fewer palettes" : `All ${PALETTES.length} palettes`}
          </button>
        </fieldset>

        {!entry || entry.appearance ? (
          <div className="field">
            <span className="field-label">Appearance</span>
            <Segmented<"light" | "dark">
              label="Appearance"
              value={theme.mode}
              onChange={(mode) => set({ mode })}
              options={[
                { id: "light", label: "Light" },
                { id: "dark", label: "Dark" },
              ]}
            />
          </div>
        ) : null}

        <button
          type="button"
          className="np-link np-more"
          aria-expanded={more}
          onClick={() => setMore((v) => !v)}
        >
          {more ? "Fewer options" : "More options"}
        </button>
        {more ? (
          <label className="field">
            <span className="field-label">Fonts</span>
            <select
              className="input"
              value={state.pairingId}
              onChange={(e) => set({ pairingId: e.target.value })}
            >
              <option value="">
                {entry ? "Template's own" : "Default"} ({theme.fonts.display.family})
              </option>
              {TYPE_PAIRINGS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
    </section>
  );
}
