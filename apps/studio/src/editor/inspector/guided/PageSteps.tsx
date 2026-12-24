/** Nothing selected: the whole project's colours, letters and spacing. */
import type { Operation, VisualDNA } from "@rune/document";
import {
  PALETTES,
  paletteOperations,
  SPACING_PRESETS,
  spacingOperations,
  TYPE_PAIRINGS,
  typePairingOperations,
} from "@rune/presets";
import { useMemo, useState } from "react";
import { cssFamily, fontsHref, useFontLink } from "../../dna/fonts-loader.ts";
import { FillGuided } from "../panels/PaintPanel.tsx";
import { useStyleCtx } from "../style-context.tsx";
import { numbers } from "./look-model.ts";
import { Ask, Chips, useSend } from "./parts.tsx";
import { RadioGrid } from "./RadioGrid.tsx";

const roleOf = (dna: VisualDNA, role: string) =>
  Object.values(dna.color)
    .find((c) => c.role === role)
    ?.value.toLowerCase();

/** The palette the project wears, told by its ground, its text and its accent. */
export const paletteNow = (dna: VisualDNA) =>
  PALETTES.find(
    (p) =>
      p.colors.bg.toLowerCase() === roleOf(dna, "bg") &&
      p.colors.text.toLowerCase() === roleOf(dna, "text") &&
      p.colors.accent.toLowerCase() === roleOf(dna, "accent"),
  )?.id ?? null;

export const pairNow = (dna: VisualDNA) =>
  TYPE_PAIRINGS.find(
    (p) => p.display.family === dna.font.display?.family && p.body.family === dna.font.body?.family,
  )?.id ?? null;

const spacingNow = (dna: VisualDNA) =>
  SPACING_PRESETS.find((s) => spacingOperations(dna, s).length === 0)?.id ?? null;

/** Colours, letters and spacing that go together, as one step. */
export function pageVariation(dna: VisualDNA, seed: number): Operation[] {
  const next = numbers(seed);
  const other = <T extends { id: string }>(list: readonly T[], now: string | null) => {
    const rest = list.filter((x) => x.id !== now);
    return rest[Math.floor(next() * rest.length)];
  };
  const palette = other(PALETTES, paletteNow(dna));
  const pair = other(TYPE_PAIRINGS, pairNow(dna));
  const space = SPACING_PRESETS[Math.floor(next() * SPACING_PRESETS.length)];
  return [
    ...(palette ? paletteOperations(dna, palette.colors) : []),
    ...(pair ? typePairingOperations(dna, pair) : []),
    ...(space ? spacingOperations(dna, space) : []),
  ];
}

export function Palettes() {
  const { dna } = useStyleCtx();
  const send = useSend();
  const now = paletteNow(dna);
  const [mode, setMode] = useState<"light" | "dark">(
    PALETTES.find((p) => p.id === now)?.mode ?? "light",
  );
  return (
    <Ask title="Colours of the project">
      <Chips
        label="Light or dark"
        value={mode}
        options={[
          ["light", "Light"],
          ["dark", "Dark"],
        ]}
        onPick={setMode}
      />
      <RadioGrid label="Palette">
        {PALETTES.filter((p) => p.mode === mode).map((p) => (
          // biome-ignore lint/a11y/useSemanticElements: colours in a single choice
          <button
            key={p.id}
            type="button"
            role="radio"
            className="gd-palette"
            aria-checked={p.id === now}
            aria-label={p.name}
            onClick={() => send(paletteOperations(dna, p.colors), `Palette ${p.name}`)}
          >
            <span
              data-look-skip
              aria-hidden
              style={{ background: p.colors.bg, color: p.colors.text }}
            >
              Ag
              <i style={{ background: p.colors.accent }} />
              <i style={{ background: p.colors.surface }} />
            </span>
            <span>{p.name}</span>
          </button>
        ))}
      </RadioGrid>
    </Ask>
  );
}

export function Pairs() {
  const { dna } = useStyleCtx();
  const send = useSend();
  const href = useMemo(
    () => fontsHref(TYPE_PAIRINGS.flatMap((p) => [p.display, p.body]).map((f) => ({ ...f }))),
    [],
  );
  useFontLink(href);
  const now = pairNow(dna);
  return (
    <Ask title="Letters of the project">
      <RadioGrid label="Font pair">
        {TYPE_PAIRINGS.map((p) => (
          // biome-ignore lint/a11y/useSemanticElements: two fonts in a single choice
          <button
            key={p.id}
            type="button"
            role="radio"
            className="gd-pair"
            aria-checked={p.id === now}
            aria-label={p.name}
            onClick={() => send(typePairingOperations(dna, p), `Font pair ${p.name}`)}
          >
            <b
              data-look-skip
              style={{ fontFamily: cssFamily(p.display.family, p.display.fallback) }}
            >
              {p.display.family}
            </b>
            <span data-look-skip style={{ fontFamily: cssFamily(p.body.family, p.body.fallback) }}>
              {p.body.family}
            </span>
          </button>
        ))}
      </RadioGrid>
    </Ask>
  );
}

export function Spacing() {
  const { dna } = useStyleCtx();
  const send = useSend();
  return (
    <Ask title="Spacing of the project">
      <Chips
        label="Spacing mood"
        value={spacingNow(dna)}
        options={SPACING_PRESETS.map((s) => [s.id, s.name] as const)}
        onPick={(id) => {
          const preset = SPACING_PRESETS.find((s) => s.id === id);
          if (preset) send(spacingOperations(dna, preset), `Spacing ${preset.name}`);
        }}
      />
    </Ask>
  );
}

export function PageLook() {
  return (
    <>
      <Palettes />
      <Spacing />
    </>
  );
}

export function PageColour() {
  return (
    <>
      <Palettes />
      <Ask title="Behind this page">
        <FillGuided />
      </Ask>
    </>
  );
}
