/** The choices for paper. Lengths are kept in millimetres and shown in the chosen unit. */
import { fromPt, PAPERS, type PaperId, pxToPt, toPt, type Unit } from "@rune/print";
import { useState } from "react";
import { Amount, Check, Choice } from "./fields.tsx";
import type { PrintSettings } from "./print-settings.ts";

const UNITS: [Unit, string][] = [
  ["mm", "Millimetres"],
  ["cm", "Centimetres"],
  ["in", "Inches"],
  ["pt", "Points"],
];
const PLACES: Record<Unit, number> = { mm: 1, cm: 2, in: 3, pt: 1 };

export function PrintPanel({
  print,
  page,
  profileName,
  profileError,
  inks = [],
  onChange,
  onProfile,
}: {
  print: PrintSettings;
  /** Size of the first page in design pixels. */
  page: { width: number; height: number } | undefined;
  profileName: string | null;
  profileError: string | null;
  /** Names of the spot colours and machine lines the pages hold. */
  inks?: readonly string[];
  onChange: (patch: Partial<PrintSettings>) => void;
  onProfile: (file: File | null) => void;
}) {
  const [unit, setUnit] = useState<Unit>("mm");
  const shown = (mm: number) => Number(fromPt(toPt(mm, "mm"), unit).toFixed(PLACES[unit]));
  const length = (label: string, key: "bleed" | "slug" | "gap", max: number) => (
    <Amount
      label={label}
      value={shown(print[key])}
      min={0}
      max={shown(max)}
      step={10 ** -PLACES[unit]}
      suffix={unit}
      onChange={(v) => onChange({ [key]: fromPt(toPt(v, unit), "mm") })}
    />
  );
  const size = page
    ? [page.width, page.height]
        .map((px) => fromPt(pxToPt(px, print.ppi), unit).toFixed(PLACES[unit]))
        .join(" × ")
    : null;
  return (
    <>
      <fieldset className="xp-group">
        <legend>Paper</legend>
        <Choice label="Units" value={unit} options={UNITS} onChange={setUnit} />
        <Amount
          label="Pixels per inch"
          value={print.ppi}
          min={36}
          max={2400}
          onChange={(ppi) => onChange({ ppi })}
        />
        {size ? (
          <output className="xp-note">
            Page {size} {unit}
          </output>
        ) : null}
        {length("Bleed", "bleed", 25)}
        {length("Slug", "slug", 50)}
        <Check label="Crop marks" checked={print.crop} onChange={(crop) => onChange({ crop })} />
        <Check
          label="Registration marks"
          checked={print.registration}
          onChange={(registration) => onChange({ registration })}
        />
      </fieldset>
      <fieldset className="xp-group">
        <legend>Sheets</legend>
        <Choice
          label="Layout"
          value={print.layout}
          options={[
            ["pages", "One page a sheet"],
            ["spreads", "Facing pages"],
            ["nup", "Several on a sheet"],
            ["booklet", "Folded booklet"],
          ]}
          onChange={(layout) => onChange({ layout })}
        />
        {print.layout === "nup" ? (
          <>
            <Choice
              label="Sheet"
              value={print.paper}
              options={(Object.keys(PAPERS) as PaperId[]).map((id) => [id, PAPERS[id].label])}
              onChange={(paper) => onChange({ paper })}
            />
            {length("Space between", "gap", 50)}
            <Check
              label="Fill each sheet with one page"
              checked={print.repeat}
              onChange={(repeat) => onChange({ repeat })}
            />
          </>
        ) : null}
      </fieldset>
      <fieldset className="xp-group">
        <legend>Colour</legend>
        <Choice
          label="Inks"
          value={print.colour}
          options={[
            ["rgb", "Screen colours (RGB)"],
            ["cmyk", "Four inks (CMYK)"],
          ]}
          onChange={(colour) => onChange({ colour })}
        />
        {inks.length ? (
          <>
            <Check
              label="Spot colours and cutting lines as own inks"
              checked={print.spots !== false}
              onChange={(spots) => onChange({ spots })}
            />
            <ul className="xp-inks" aria-label="Own inks">
              {inks.map((name) => (
                <li key={name} className="xp-chip">
                  {name}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {print.colour === "cmyk" ? (
          <>
            <Amount
              label="Most ink"
              value={print.inkLimit}
              min={100}
              max={400}
              suffix="%"
              onChange={(inkLimit) => onChange({ inkLimit })}
            />
            <Check
              label="Black text overprints"
              checked={print.overprint}
              onChange={(overprint) => onChange({ overprint })}
            />
            <Check
              label="Colour bars"
              checked={print.bars}
              onChange={(bars) => onChange({ bars })}
            />
            <label className="xp-grow">
              <span>Printer's ICC profile</span>
              <input
                type="file"
                accept=".icc,.icm"
                onChange={(e) => onProfile(e.target.files?.[0] ?? null)}
              />
            </label>
            {profileError ? (
              <p className="field-error" role="alert">
                {profileError}
              </p>
            ) : (
              <p className="xp-note">
                {profileName ??
                  "No profile: black takes what cyan, magenta and yellow share. Ask your printer for theirs."}
              </p>
            )}
          </>
        ) : null}
      </fieldset>
    </>
  );
}
