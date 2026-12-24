/** Formats grouped by what they are for, those that suit this workspace first. */
import {
  AppWindow,
  Braces,
  FileArchive,
  FileCode2,
  FileImage,
  FileText,
  Globe,
  Grid3x3,
  LayoutGrid,
  type LucideIcon,
  Mail,
  PenTool,
  Presentation,
  Printer,
  Search,
} from "lucide-react";
import { useState } from "react";
import {
  EPS_NOTE,
  type ExportFormat,
  FORMATS,
  type FormatGroup,
  type FormatInfo,
  GROUP_LABEL,
} from "./settings.ts";

export const ICONS: Record<ExportFormat, LucideIcon> = {
  png: FileImage,
  jpeg: FileImage,
  webp: FileImage,
  avif: FileImage,
  tiff: FileImage,
  bmp: FileImage,
  svg: PenTool,
  pdf: FileText,
  print: Printer,
  pptx: Presentation,
  contact: LayoutGrid,
  icons: AppWindow,
  email: Mail,
  sprite: Grid3x3,
  website: Globe,
  react: FileCode2,
  tokens: Braces,
  rune: FileArchive,
};

const matches = (f: FormatInfo, query: string) =>
  `${f.label} ${f.hint} ${f.words} ${GROUP_LABEL[f.group]}`
    .toLowerCase()
    .includes(query.trim().toLowerCase());

export function FormatList({
  value,
  suited,
  available,
  disabled,
  onChange,
}: {
  value: ExportFormat;
  suited: readonly ExportFormat[];
  available: (f: ExportFormat) => boolean;
  disabled: boolean;
  onChange: (f: ExportFormat) => void;
}) {
  const [query, setQuery] = useState("");
  const shown = FORMATS.filter((f) => available(f.id) && matches(f, query));
  const first = suited.flatMap((id) => shown.filter((f) => f.id === id));
  const groups = (Object.keys(GROUP_LABEL) as FormatGroup[]).map((group) => ({
    label: GROUP_LABEL[group],
    formats: shown.filter((f) => f.group === group && !suited.includes(f.id)),
  }));
  const sections = [{ label: "Suggested", formats: first }, ...groups].filter(
    (s) => s.formats.length,
  );
  return (
    <fieldset className="xp-formats" disabled={disabled}>
      <legend className="sr-only">Format</legend>
      <label className="xp-search">
        <Search size={14} strokeWidth={1.5} aria-hidden />
        <input
          type="search"
          className="input"
          aria-label="Search formats"
          placeholder="Search formats"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="xp-list">
        {sections.map((section) => (
          <div key={section.label} className="xp-formatgroup">
            <h3>{section.label}</h3>
            {section.formats.map((f) => {
              const Icon = ICONS[f.id];
              return (
                <label
                  key={f.id}
                  className="xp-format"
                  data-checked={value === f.id || undefined}
                  data-group={f.group}
                  title={f.hint}
                >
                  <input
                    type="radio"
                    name="format"
                    checked={value === f.id}
                    onChange={() => onChange(f.id)}
                  />
                  <Icon size={16} strokeWidth={1.5} aria-hidden />
                  <span>
                    <strong>{f.label}</strong>
                  </span>
                </label>
              );
            })}
          </div>
        ))}
        {query.trim().toLowerCase() === "eps" ? (
          <p className="xp-note">{EPS_NOTE}</p>
        ) : sections.length === 0 ? (
          <p className="xp-note">No format by that name.</p>
        ) : null}
      </div>
    </fieldset>
  );
}
