import type { Operation } from "@rune/document";
import {
  checkPalette,
  PALETTES,
  type PalettePreset,
  paletteFromBrandColor,
  paletteOperations,
  RADIUS_PRESETS,
  radiusOperations,
  SPACING_PRESETS,
  spacingOperations,
  TYPE_PAIRINGS,
  TYPE_SCALES,
  typePairingOperations,
  typeScaleOperations,
} from "@rune/presets";
import { Check, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, Segmented } from "../../ui/primitives.tsx";
import { cssFamily, fontsHref, useFontLink } from "./fonts-loader.ts";
import { ErrorLine, parseHex } from "./inputs.tsx";
import { useDna, useDnaActions } from "./use-dna.ts";

type Colors = PalettePreset["colors"];
const ROLE_ORDER = ["bg", "surface", "text", "muted", "accent", "onAccent", "border"] as const;

function Swatches({ colors }: { colors: Colors }) {
  return (
    <span className="dna-swatches" aria-hidden>
      {ROLE_ORDER.map((r) => (
        <span key={r} className="dna-swatch-chip" style={{ background: colors[r] }} />
      ))}
    </span>
  );
}

function AuditList({ colors }: { colors: Colors }) {
  const checks = checkPalette(colors);
  return (
    <ul className="dna-audit" aria-label="Contrast results">
      {checks.map((c) => (
        <li key={c.role} data-ok={c.ok}>
          {c.ok ? <Check size={12} aria-hidden /> : <X size={12} aria-hidden />}
          {c.role} <strong>{c.ratio.toFixed(1)}:1</strong>
        </li>
      ))}
    </ul>
  );
}

function Gallery({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="dna-section" aria-label={title}>
      <header className="dna-section-head">
        <h3>{title}</h3>
      </header>
      {children}
    </section>
  );
}

export function PresetsSection() {
  const dna = useDna();
  const actions = useDnaActions();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<"all" | "light" | "dark">("all");
  const [tag, setTag] = useState("all");
  const [brand, setBrand] = useState("#3d5afe");
  const [brandMode, setBrandMode] = useState<"light" | "dark">("light");

  const tags = useMemo(() => ["all", ...new Set(PALETTES.flatMap((p) => p.tags))].sort(), []);
  const palettes = PALETTES.filter(
    (p) => (mode === "all" || p.mode === mode) && (tag === "all" || p.tags.includes(tag)),
  );
  const pairingHref = useMemo(
    () => fontsHref(TYPE_PAIRINGS.flatMap((p) => [p.display, p.body]).map((f) => ({ ...f }))),
    [],
  );
  useFontLink(pairingHref);

  const apply = (ops: Operation[], label: string) => {
    const problem = actions.run(ops, label);
    setError(problem);
    setNotice(problem ? null : `${label} applied. Undo reverts it in one step.`);
  };

  const brandHex = parseHex(brand);
  const hex = brandHex.ok ? brandHex.value : null;
  const brandColors: Colors | null = useMemo(() => {
    if (!hex) return null;
    try {
      return paletteFromBrandColor(hex, brandMode);
    } catch {
      return null;
    }
  }, [hex, brandMode]);

  return (
    <>
      <ErrorLine message={error} />
      {notice ? (
        <p className="dna-notice" role="status">
          {notice}
        </p>
      ) : null}

      <Gallery title="Palettes">
        <div className="dna-filters">
          <Segmented<"all" | "light" | "dark">
            label="Palette mode"
            value={mode}
            onChange={setMode}
            options={[
              { id: "all", label: "All" },
              { id: "light", label: "Light" },
              { id: "dark", label: "Dark" },
            ]}
          />
          <select
            className="input dna-select"
            aria-label="Palette tag"
            value={tag}
            onChange={(e) => setTag(e.target.value)}
          >
            {tags.map((t) => (
              <option key={t} value={t}>
                {t === "all" ? "All tags" : t}
              </option>
            ))}
          </select>
        </div>
        <ul className="dna-cards">
          {palettes.map((p) => (
            <li key={p.id} className="dna-card">
              <Swatches colors={p.colors} />
              <span className="dna-card-name">{p.name}</span>
              <span className="dna-card-meta">
                {p.mode} · {p.tags.join(", ")}
              </span>
              <Button
                aria-label={`Apply palette ${p.name}`}
                onPress={() => apply(paletteOperations(dna, p.colors), `Apply palette ${p.name}`)}
              >
                Apply
              </Button>
            </li>
          ))}
          {palettes.length === 0 ? (
            <li className="hint">No palettes match these filters.</li>
          ) : null}
        </ul>
      </Gallery>

      <Gallery title="Generate from brand colour">
        <div className="dna-filters">
          <input
            type="color"
            className="dna-picker"
            aria-label="Brand colour picker"
            value={brandHex.ok ? brandHex.value.slice(0, 7) : "#3d5afe"}
            onChange={(e) => setBrand(e.target.value)}
          />
          <input
            className="input dna-hex"
            aria-label="Brand colour hex"
            value={brand}
            spellCheck={false}
            onChange={(e) => setBrand(e.target.value)}
          />
          <Segmented<"light" | "dark">
            label="Generated palette mode"
            value={brandMode}
            onChange={setBrandMode}
            options={[
              { id: "light", label: "Light" },
              { id: "dark", label: "Dark" },
            ]}
          />
        </div>
        {brandColors ? (
          <div className="dna-card dna-card-wide">
            <Swatches colors={brandColors} />
            <AuditList colors={brandColors} />
            <Button
              variant="primary"
              onPress={() =>
                apply(
                  paletteOperations(dna, brandColors),
                  `Apply ${brandMode} palette from brand colour`,
                )
              }
            >
              Apply generated palette
            </Button>
          </div>
        ) : (
          <p className="dna-error" role="alert">
            Enter a hex colour such as #3d5afe.
          </p>
        )}
      </Gallery>

      <Gallery title="Type pairings">
        <ul className="dna-cards">
          {TYPE_PAIRINGS.map((p) => (
            <li key={p.id} className="dna-card">
              <span
                className="dna-pair-display"
                style={{ fontFamily: cssFamily(p.display.family, p.display.fallback) }}
              >
                {p.display.family}
              </span>
              <span
                className="dna-pair-body"
                style={{ fontFamily: cssFamily(p.body.family, p.body.fallback) }}
              >
                {p.body.family}: Design that reads well at every size.
              </span>
              <span className="dna-card-meta">
                {p.name} · {p.tags.join(", ")}
              </span>
              <Button
                aria-label={`Apply type pairing ${p.name}`}
                onPress={() => apply(typePairingOperations(dna, p), `Apply type pairing ${p.name}`)}
              >
                Apply
              </Button>
            </li>
          ))}
        </ul>
      </Gallery>

      <Gallery title="Type scale, spacing and radius">
        <h4 className="dna-subhead">Type scale</h4>
        <ul className="dna-cards">
          {TYPE_SCALES.map((s) => (
            <li key={s.id} className="dna-card">
              <span className="dna-card-name">{s.name}</span>
              <span className="dna-card-meta">
                base {s.baseSize}px · ratio {s.ratio}
              </span>
              <Button
                aria-label={`Apply type scale ${s.name}`}
                onPress={() => apply(typeScaleOperations(dna, s), `Apply type scale ${s.name}`)}
              >
                Apply
              </Button>
            </li>
          ))}
        </ul>
        <h4 className="dna-subhead">Spacing</h4>
        <ul className="dna-cards">
          {SPACING_PRESETS.map((s) => (
            <li key={s.id} className="dna-card">
              <span className="dna-card-name">{s.name}</span>
              <span className="dna-card-meta">base unit {s.base}px</span>
              <Button
                aria-label={`Apply spacing ${s.name}`}
                onPress={() => apply(spacingOperations(dna, s), `Apply spacing ${s.name}`)}
              >
                Apply
              </Button>
            </li>
          ))}
        </ul>
        <h4 className="dna-subhead">Radius</h4>
        <ul className="dna-cards">
          {RADIUS_PRESETS.map((r) => (
            <li key={r.id} className="dna-card">
              <span className="dna-radius-demo" aria-hidden>
                {["sm", "md", "lg"].map((k) => (
                  <span
                    key={k}
                    className="dna-radius-box"
                    style={{ borderRadius: Math.min(r.values[k] ?? 0, 22) }}
                  />
                ))}
              </span>
              <span className="dna-card-name">{r.name}</span>
              <Button
                aria-label={`Apply radius ${r.name}`}
                onPress={() => apply(radiusOperations(dna, r), `Apply radius ${r.name}`)}
              >
                Apply
              </Button>
            </li>
          ))}
        </ul>
      </Gallery>
    </>
  );
}
