/** The inside of the colour picker: field, sliders, exact values, contrast and libraries. */
import type { Operation } from "@rune/document";
import { Lock, LockOpen, Pipette, Plus } from "lucide-react";
import { type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  type Color,
  ColorArea,
  ColorSlider,
  ColorThumb,
  OverlayTriggerStateContext,
  parseColor,
  SliderTrack,
} from "react-aria-components";
import { Segmented } from "../../ui/primitives.tsx";
import { workspaceInfo, workspaceOf } from "../../workspaces/registry.ts";
import { IconAction, IconToggle } from "../controls/index.tsx";
import { uniqueKey } from "../dna/dna-model.ts";
import { CLEARLY, useLook, usePrintLook } from "../export/print-look.ts";
import { designColours } from "../inspector/colour-value.ts";
import { DraftInput } from "../inspector/DraftInput.tsx";
import { listTokens } from "../inspector/tokens-list.ts";
import { type ParseResult, parseNumber, stepNumber } from "../inspector/units.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Everywhere } from "./Everywhere.tsx";
import {
  type Against,
  contrastOf,
  fromHsv,
  fromOklch,
  type Hsv,
  harmoniesOf,
  hexOf,
  levelOf,
  nearestPassing,
  parseAny,
  type Rgba,
  shadesOf,
  toHsl,
  toHsv,
  toOklch,
  unreadable,
} from "./maths.ts";
import { recentColours, rememberColour } from "./recent.ts";
import { recolourToken } from "./token-colour.ts";
import "./colour.css";

export type ColourValue = string | { token: string };

type Format = "hex" | "rgb" | "hsl" | "oklch";
type Library = "library" | "shades" | "harmony";

// What the person chose last, for the next time the picker opens.
let lastFormat: Format = "hex";
let lastLibrary: Library = "library";
let keepReadable = false;

const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };
const round = (n: number, digits = 0) => Number(n.toFixed(digits));

export function Swatch({ colour, className = "" }: { colour: string; className?: string }) {
  return (
    <span
      className={`cp-chip ${className}`}
      data-none={colour === "transparent" ? "" : undefined}
      style={{ "--chip": colour } as React.CSSProperties}
      aria-hidden
    />
  );
}

/** Squares to pick from. `dot` marks the ones that read well where the colour is used. */
function Swatches({
  label,
  items,
  current,
  onPick,
}: {
  label: string;
  items: { id: string; name: string; colour: string; dot?: boolean; text?: string }[];
  current?: string | undefined;
  onPick: (id: string) => void;
}) {
  return (
    <fieldset className="cp-swatches" aria-label={label}>
      {items.map((s) => (
        <button
          key={s.id}
          type="button"
          className="cp-swatch"
          aria-label={s.name}
          aria-pressed={current === s.id}
          title={s.text ?? s.name}
          onClick={() => onPick(s.id)}
        >
          <Swatch colour={s.colour} />
          {s.dot ? <i className="cp-passes" aria-hidden /> : null}
        </button>
      ))}
    </fieldset>
  );
}

function Caption({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="cp-caption">
      <span>{children}</span>
      {action}
    </div>
  );
}

// ── exact values ──────────────────────────────────────────────────────────────

interface Channel {
  name: string;
  max: number;
  step: number;
  digits: number;
}
const CHANNELS: Record<Exclude<Format, "hex">, Channel[]> = {
  rgb: ["Red", "Green", "Blue"].map((name) => ({ name, max: 255, step: 1, digits: 0 })),
  hsl: [
    { name: "Hue", max: 360, step: 1, digits: 0 },
    { name: "Saturation", max: 100, step: 1, digits: 0 },
    { name: "Lightness", max: 100, step: 1, digits: 0 },
  ],
  oklch: [
    { name: "Lightness", max: 100, step: 1, digits: 1 },
    { name: "Chroma", max: 0.4, step: 0.01, digits: 3 },
    { name: "Hue", max: 360, step: 1, digits: 0 },
  ],
};

function channelsOf(c: Rgba, format: Exclude<Format, "hex">): number[] {
  if (format === "rgb") return [c.r, c.g, c.b];
  if (format === "hsl") {
    const { h, s, l } = toHsl(c);
    return [h, s * 100, l * 100];
  }
  const { l, c: chroma, h } = toOklch(c);
  return [l * 100, chroma, h];
}

function fromChannels(v: number[], format: Exclude<Format, "hex">, a: number): Rgba {
  const [x = 0, y = 0, z = 0] = v;
  if (format === "rgb") return { r: x, g: y, b: z, a };
  if (format === "oklch") return fromOklch({ l: x / 100, c: y, h: z }, a);
  return { ...(parseAny(`hsl(${x} ${y}% ${z}%)`) ?? BLACK), a };
}

const PERCENT = { min: 0, max: 100, int: true };
export const percentInput = {
  inputMode: "decimal" as const,
  toText: (v: number) => `${v}%`,
  parse: (t: string) => parseNumber(t.replace("%", ""), PERCENT),
  step: (t: string, d: 1 | -1, s: boolean) => stepNumber(t.replace("%", ""), d, s, 1, PERCENT),
};

function Values({
  label,
  colour,
  focus,
  onPick,
  onError,
}: {
  label: string;
  colour: Rgba;
  focus: boolean;
  onPick: (c: Rgba) => void;
  onError: (m: string | null) => void;
}) {
  const [format, setFormat] = useState<Format>(lastFormat);
  const hex = useRef<HTMLInputElement>(null);
  const popover = useContext(OverlayTriggerStateContext);
  // Open, type, Enter.
  useEffect(() => {
    if (!focus) return;
    hex.current?.focus();
    hex.current?.select();
  }, [focus]);
  const solid = { ...colour, a: 1 };
  const parse = (t: string): ParseResult<string> => {
    const c = parseAny(t);
    return c ? { ok: true, value: hexOf(c) } : { ok: false, error: "Not a colour" };
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Enter in a field closes the picker
    <div
      className="cp-values"
      data-format={format}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) popover?.close();
      }}
    >
      <select
        className="input si-select"
        aria-label="Format"
        value={format}
        onChange={(e) => {
          lastFormat = e.target.value as Format;
          setFormat(lastFormat);
        }}
      >
        <option value="hex">Hex</option>
        <option value="rgb">RGB</option>
        <option value="hsl">HSL</option>
        <option value="oklch">OKLCH</option>
      </select>
      {format === "hex" ? (
        <DraftInput<string>
          label={`${label} hex`}
          value={hexOf(solid)}
          inputRef={hex}
          toText={(v) => v}
          parse={parse}
          onCommit={(v) => {
            const c = v === undefined ? null : parseAny(v);
            if (c) onPick(c.a < 1 ? c : { ...c, a: colour.a });
          }}
          onError={onError}
        />
      ) : (
        CHANNELS[format].map((ch, i) => {
          const all = channelsOf(colour, format);
          const rules = { min: 0, max: ch.max };
          return (
            <DraftInput<number>
              key={`${format}${ch.name}`}
              label={ch.name}
              value={round(all[i] ?? 0, ch.digits)}
              inputMode="decimal"
              toText={String}
              parse={(t) => parseNumber(t, rules)}
              step={(t, d, s) => stepNumber(t, d, s, ch.step, rules)}
              onCommit={(v) =>
                v !== undefined &&
                onPick(
                  fromChannels(
                    all.map((old, j) => (j === i ? v : old)),
                    format,
                    colour.a,
                  ),
                )
              }
              onError={onError}
            />
          );
        })
      )}
      <DraftInput<number>
        label="Opacity"
        value={Math.round(colour.a * 100)}
        {...percentInput}
        onCommit={(v) => v !== undefined && onPick({ ...colour, a: v / 100 })}
        onError={onError}
      />
    </div>
  );
}

// ── contrast ──────────────────────────────────────────────────────────────────

function Contrast({
  colour,
  against,
  locked,
  onLock,
  onPick,
}: {
  colour: Rgba;
  against: Against;
  locked: boolean;
  onLock: (on: boolean) => void;
  onPick: (c: Rgba) => void;
}) {
  const ratio = contrastOf(colour, against);
  const level = levelOf(ratio, against.need);
  const fix = level ? null : nearestPassing(colour, against);
  const [under] = against.behind;
  const letters = against.role === "text" ? colour : (against.text ?? colour);
  const ground = against.role === "text" ? under : colour;
  return (
    <fieldset className="cp-contrast" aria-label="Contrast">
      <span
        className="cp-sample"
        style={{
          color: hexOf(letters),
          background: `linear-gradient(${ground ? hexOf(ground) : "none"} 0 0), ${under ? hexOf(under) : "none"}`,
        }}
        aria-hidden
      >
        Aa
      </span>
      <output className="cp-ratio" data-ok={level ? "" : undefined}>
        {(Math.floor(ratio * 10) / 10).toFixed(1)} <strong>{level ?? "Low"}</strong>
      </output>
      {fix ? (
        <button type="button" className="cp-fix" onClick={() => onPick(fix)}>
          <Swatch colour={hexOf(fix)} />
          Fix
        </button>
      ) : null}
      <IconToggle
        label="Keep readable"
        icon={locked ? Lock : LockOpen}
        isOn={locked}
        onChange={onLock}
      />
    </fieldset>
  );
}

/** Dots over the part of the field where text would be too hard to read. */
function Unreadable({ hue, alpha, against }: { hue: number; alpha: number; against: Against }) {
  const marks = useMemo(() => unreadable(hue, alpha, against), [hue, alpha, against]);
  const path = (light: boolean) =>
    marks
      .filter(([s, v]) => v > 0.65 && s < 0.6 === light)
      .map(([s, v]) => `M${round(s * 256, 1)} ${round((1 - v) * 148, 1)}h.01`)
      .join("");
  return (
    <svg className="cp-unreadable" viewBox="0 0 256 148" preserveAspectRatio="none" aria-hidden>
      <path d={path(false)} stroke="rgb(255 255 255 / 0.5)" />
      <path d={path(true)} stroke="rgb(0 0 0 / 0.38)" />
    </svg>
  );
}

// ── print ─────────────────────────────────────────────────────────────────────

/** The nearest colour that inks can reach, for work that is printed. */
function InPrint({ colour, onPick }: { colour: Rgba; onPick: (c: Rgba) => void }) {
  const forPrint = useEditor((s) => workspaceInfo(workspaceOf(s.doc).id)?.group === "print");
  const { picker } = usePrintLook();
  const look = useLook(picker ?? forPrint);
  const printed = look?.(colour.r, colour.g, colour.b);
  if (!printed || printed.away < CLEARLY || colour.a === 0) return null;
  const [r, g, b] = printed.rgb.map(Math.round) as [number, number, number];
  const nearest = { r, g, b, a: colour.a };
  return (
    <fieldset className="cp-contrast" aria-label="In print">
      <span className="cp-print">Cannot be printed</span>
      <button type="button" className="cp-fix" onClick={() => onPick(nearest)}>
        <Swatch colour={hexOf(nearest)} />
        Nearest
      </button>
    </fieldset>
  );
}

// ── the panel ─────────────────────────────────────────────────────────────────

type EyeDropperApi = { open(): Promise<{ sRGBHex: string }> };

export function ColourPanel({
  label,
  value,
  shown,
  against,
  none = true,
  focus = true,
  onPick,
  onError,
}: {
  label: string;
  value: ColourValue | undefined;
  /** What is on the canvas while nothing is set. */
  shown?: string | undefined;
  against?: (() => Against | null) | undefined;
  /** Offer "no colour". */
  none?: boolean;
  /** Start in the hex field. */
  focus?: boolean;
  onPick: (value: ColourValue) => void;
  onError: (message: string | null) => void;
}) {
  const store = useEditorStore();
  const dna = useEditor((s) => s.doc.dna);
  const nodes = useEditor((s) => s.doc.nodes);
  const tokens = useMemo(() => listTokens(dna, "color"), [dna]);
  const path = typeof value === "object" ? value.token : undefined;
  const key = path?.slice("color.".length);
  const token = tokens.find((t) => t.path === path);
  const text = typeof value === "string" ? value : (token?.swatch ?? shown ?? "#000000");
  const outside = parseAny(text) ?? BLACK;

  // Hue survives grey and black, which a hex value cannot say.
  const [hsva, setHsva] = useState<Hsv & { a: number }>(() => ({
    ...toHsv(outside),
    a: outside.a,
  }));
  let now = fromHsv(hsva, hsva.a);
  if (hexOf(now) !== hexOf(outside)) {
    const next = { ...toHsv(outside), a: outside.a };
    if (next.s === 0 || next.v === 0) next.h = hsva.h;
    setHsva(next);
    now = outside;
  }

  const [everywhere, setEverywhere] = useState(false);
  const wide = everywhere && key !== undefined && token !== undefined;
  const before = useRef(dna);
  const [locked, setLocked] = useState(keepReadable);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a changed palette changes what is behind
  const limits = useMemo(() => against?.() ?? null, [dna]);

  const picked = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (picked.current) rememberColour(picked.current);
    },
    [],
  );

  const fail = (ops: Operation[], name: string, group: string) => {
    const r = store.getState().dispatch(ops, { label: name, coalesceKey: group });
    onError(r.ok ? null : r.error.message);
    return r.ok;
  };
  const pick = (c: Rgba, hsv?: Hsv) => {
    const kept = locked && limits && !wide ? (nearestPassing(c, limits) ?? c) : c;
    const hex = hexOf(kept);
    if (hsv && kept === c) setHsva({ ...hsv, a: c.a });
    picked.current = hex;
    onError(null);
    if (wide) {
      fail(
        recolourToken(dna, before.current, key, hex, locked),
        `Change ${key} everywhere`,
        `dna:color.${key}`,
      );
    } else onPick(hex);
  };
  /** From an empty colour the first pick is a solid one. */
  const alpha = hsva.a === 0 ? 1 : hsva.a;
  const pickHex = (hex: string) => {
    const c = parseAny(hex);
    if (c) pick(c.a < 1 ? c : { ...c, a: alpha });
  };
  const fromScreen = async () => {
    const Dropper = (window as unknown as { EyeDropper: new () => EyeDropperApi }).EyeDropper;
    try {
      pickHex((await new Dropper().open()).sRGBHex);
    } catch {
      // Cancelled with Escape.
    }
  };
  const colour = parseColor(`hsba(${hsva.h}, ${hsva.s * 100}%, ${hsva.v * 100}%, ${hsva.a})`);
  const change = (next: Color, fade = false) => {
    const at = {
      h: next.getChannelValue("hue"),
      s: next.getChannelValue("saturation") / 100,
      v: next.getChannelValue("brightness") / 100,
    };
    pick(fromHsv(at, fade ? next.getChannelValue("alpha") : alpha), at);
  };

  return (
    <div className="cp">
      {token ? (
        <div className="cp-token">
          <span className="cp-token-name">
            <Swatch colour={token.swatch ?? ""} />
            {token.key}
          </span>
          <Segmented<"here" | "all">
            label="Change"
            value={everywhere ? "all" : "here"}
            onChange={(v) => {
              before.current = dna;
              setEverywhere(v === "all");
            }}
            options={[
              { id: "here", label: "Here" },
              { id: "all", label: "Everywhere" },
            ]}
          />
        </div>
      ) : null}
      {wide && path ? <Everywhere path={path} /> : null}
      <ColorArea
        className="cp-area"
        aria-label="Colour field"
        colorSpace="hsb"
        xChannel="saturation"
        yChannel="brightness"
        value={colour}
        onChange={change}
      >
        {limits && !wide ? <Unreadable hue={hsva.h} alpha={alpha} against={limits} /> : null}
        <ColorThumb className="cp-thumb" />
      </ColorArea>
      <div className="cp-sliders">
        {"EyeDropper" in window ? (
          <IconAction
            label="Pick from the screen"
            icon={Pipette}
            onPress={() => void fromScreen()}
          />
        ) : null}
        <div>
          <ColorSlider
            aria-label="Hue"
            colorSpace="hsb"
            channel="hue"
            value={colour}
            onChange={(c) => change(c)}
          >
            <SliderTrack className="cp-track">
              <ColorThumb className="cp-thumb" />
            </SliderTrack>
          </ColorSlider>
          <ColorSlider
            aria-label="Opacity"
            colorSpace="hsb"
            channel="alpha"
            value={colour}
            onChange={(c) => change(c, true)}
          >
            <SliderTrack
              className="cp-track"
              style={{
                background: `linear-gradient(90deg, transparent, ${hexOf({ ...now, a: 1 })}), var(--chequer)`,
              }}
            >
              <ColorThumb className="cp-thumb" />
            </SliderTrack>
          </ColorSlider>
        </div>
      </div>
      <Values label={label} colour={now} focus={focus} onPick={pick} onError={onError} />
      {limits && !wide ? (
        <Contrast
          colour={now}
          against={limits}
          locked={locked}
          onLock={(on) => {
            keepReadable = on;
            setLocked(on);
          }}
          onPick={pick}
        />
      ) : null}
      <InPrint colour={now} onPick={pick} />
      {wide && ["accent", "bg"].includes(dna.color[key]?.role ?? "") ? (
        <label className="cp-keep">
          <input
            type="checkbox"
            checked={locked}
            onChange={(e) => {
              keepReadable = e.target.checked;
              setLocked(e.target.checked);
            }}
          />
          Text on it stays readable
        </label>
      ) : null}
      <Libraries
        label={label}
        colour={now}
        value={value}
        limits={wide ? null : limits}
        none={none}
        own={designColours(
          nodes,
          tokens.map((t) => t.swatch ?? ""),
          16,
        )}
        onHex={pickHex}
        onValue={(v) => {
          onError(null);
          setEverywhere(false);
          onPick(v);
        }}
        onSave={(shades, name) => {
          const base = uniqueKey(dna.color, name);
          const made = shades
            ? shadesOf(now).map((s) => ({ key: `${base}-${s.name}`, value: s.hex }))
            : [{ key: base, value: hexOf(now) }];
          const ops = made.map(
            (m): Operation => ({
              type: "token.upsert",
              params: { group: "color", key: m.key, value: { value: m.value, role: "other" } },
            }),
          );
          if (fail(ops, "Save colour", `save:${base}`) && !shades) {
            onPick({ token: `color.${base}` });
          }
        }}
      />
    </div>
  );
}

function Libraries({
  label,
  colour,
  value,
  limits,
  none,
  own,
  onHex,
  onValue,
  onSave,
}: {
  label: string;
  colour: Rgba;
  value: ColourValue | undefined;
  limits: Against | null;
  none: boolean;
  own: string[];
  onHex: (hex: string) => void;
  onValue: (value: ColourValue) => void;
  onSave: (shades: boolean, name: string) => void;
}) {
  const dna = useEditor((s) => s.doc.dna);
  const [tab, setTab] = useState<Library>(lastLibrary);
  const [find, setFind] = useState("");
  const [naming, setNaming] = useState<null | "colour" | "shades">(null);
  const [recent] = useState(recentColours);
  const query = find.trim().toLowerCase();
  const passes = (hex: string | undefined) => {
    const c = limits && hex ? parseAny(hex) : null;
    return c !== null && limits !== null && contrastOf(c, limits) >= limits.need;
  };
  const tokens = listTokens(dna, "color").filter(
    (t) =>
      t.key.toLowerCase().includes(query) ||
      (dna.color[t.key]?.role ?? "").includes(query) ||
      t.detail.toLowerCase().includes(query),
  );
  const typed = query ? parseAny(query) : null;
  const hexes = (list: string[]) =>
    list
      .filter((c) => c.includes(query))
      .map((c) => ({ id: c, name: c, colour: c, dot: passes(c) }));
  const current = typeof value === "object" ? value.token : value;
  const saver = naming ? (
    <form
      className="cp-save"
      onSubmit={(e) => {
        e.preventDefault();
        const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
        if (!name) return;
        onSave(naming === "shades", name);
        setNaming(null);
      }}
    >
      <input
        className="input"
        name="name"
        aria-label="Name"
        placeholder="Name"
        maxLength={40}
        // biome-ignore lint/a11y/noAutofocus: opened by the person to type a name
        autoFocus
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          setNaming(null);
        }}
      />
      <button type="submit" className="btn btn-primary">
        Save
      </button>
    </form>
  ) : null;

  return (
    <div className="cp-libraries">
      <Segmented<Library>
        label="Colours"
        value={tab}
        onChange={(next) => {
          lastLibrary = next;
          setTab(next);
          setNaming(null);
        }}
        options={[
          { id: "library", label: "Library" },
          { id: "shades", label: "Shades" },
          { id: "harmony", label: "Harmony" },
        ]}
      />
      {tab === "library" ? (
        <>
          <input
            className="input si-input"
            type="search"
            aria-label="Find a colour"
            placeholder="Find"
            value={find}
            onChange={(e) => setFind(e.target.value)}
          />
          {typed ? (
            <Swatches
              label="Match"
              items={[{ id: hexOf(typed), name: query, colour: hexOf(typed) }]}
              onPick={onHex}
            />
          ) : null}
          <Caption
            action={
              <IconAction
                label="Save as new colour"
                icon={Plus}
                onPress={() => setNaming("colour")}
              />
            }
          >
            Design system
          </Caption>
          {saver}
          <Swatches
            label={`${label} tokens`}
            current={current}
            items={[
              ...tokens.map((t) => ({
                id: t.path,
                name: t.key,
                colour: t.swatch ?? "",
                dot: passes(t.swatch),
                text: `${t.key} ${t.detail}`,
              })),
              ...(none && !query
                ? [{ id: "transparent", name: "None", colour: "transparent" }]
                : []),
            ]}
            onPick={(id) => onValue(id === "transparent" ? id : { token: id })}
          />
          {hexes(own).length ? (
            <>
              <Caption>This design</Caption>
              <Swatches
                label={`${label}: colours in this design`}
                current={current}
                items={hexes(own)}
                onPick={onValue}
              />
            </>
          ) : null}
          {hexes(recent).length ? (
            <>
              <Caption>Recent</Caption>
              <Swatches
                label="Recent colours"
                current={current}
                items={hexes(recent)}
                onPick={onValue}
              />
            </>
          ) : null}
        </>
      ) : tab === "shades" ? (
        <>
          <Caption
            action={
              <IconAction label="Save all shades" icon={Plus} onPress={() => setNaming("shades")} />
            }
          >
            Light to dark
          </Caption>
          {saver}
          <div className="cp-ramp">
            <Swatches
              label="Shades"
              current={hexOf({ ...colour, a: 1 })}
              items={shadesOf(colour).map((s) => ({
                id: s.hex,
                name: `Shade ${s.name}`,
                colour: s.hex,
                dot: passes(s.hex),
                text: `${s.name} ${s.hex}`,
              }))}
              onPick={onHex}
            />
          </div>
        </>
      ) : (
        harmoniesOf(colour).map((h) => (
          <div key={h.name} className="cp-harmony">
            <span>{h.name}</span>
            <Swatches
              label={h.name}
              current={hexOf({ ...colour, a: 1 })}
              items={h.colours.map((c) => ({ id: c, name: c, colour: c, dot: passes(c) }))}
              onPick={onHex}
            />
          </div>
        ))
      )}
    </div>
  );
}
