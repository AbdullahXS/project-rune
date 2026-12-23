import {
  ColorValueSchema,
  LengthSchema,
  RadiusValueSchema,
  SpaceValueSchema,
  type StyleKey,
  type StyleProps,
  type TokenGroup,
} from "@rune/document";
import { Pipette, RotateCcw } from "lucide-react";
import { createContext, type ReactNode, useContext, useMemo, useRef, useState } from "react";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { useEditor } from "../store-context.tsx";
import { designColours, splitAlpha, withAlpha } from "./colour-value.ts";
import { DraftInput } from "./DraftInput.tsx";
import { type StyleChange, useStyleCtx } from "./style-context.tsx";
import { TARGET_LABEL } from "./style-target.ts";
import { listTokens, tokenName } from "./tokens-list.ts";
import {
  formatLength,
  type LengthRules,
  type LengthValue,
  type NumberRules,
  parseLength,
  parseNumber,
  stepLength,
  stepNumber,
} from "./units.ts";

type EyeDropperApi = { open(): Promise<{ sRGBHex: string }> };

// ── row ───────────────────────────────────────────────────────────────────────

export interface RowApi {
  run(change: StyleChange): void;
  setError(message: string | null): void;
}

/** Inside closed `RareRows`, a row shows itself only while its property is in use. */
const HideUnused = createContext(false);
const opened = new Set<string>();

/** Settings few designs need. Those in use always show; the rest wait behind "More". */
export function RareRows({ id, children }: { id: string; children: ReactNode }) {
  const [open, setOpen] = useState(opened.has(id));
  return (
    <>
      <HideUnused value={!open}>{children}</HideUnused>
      <Button
        variant="ghost"
        aria-expanded={open}
        onPress={() => {
          if (open) opened.delete(id);
          else opened.add(id);
          setOpen(!open);
        }}
      >
        {open ? "Less" : "More"}
      </Button>
    </>
  );
}

/** One labelled property: state (set / inherited / unset), reset control and inline error. */
export function PropRow({
  label,
  short,
  keys,
  children,
  wide,
}: {
  /** Accessible name of the property, also used for the reset button. */
  label: string;
  /** Visible label, defaults to `label`. */
  short?: string;
  keys: StyleKey[];
  children: (api: RowApi) => ReactNode;
  wide?: boolean;
}) {
  const ctx = useStyleCtx();
  const [error, setError] = useState<string | null>(null);
  const states = keys.map((k) => ctx.resolve(k));
  const anySet = states.some((s) => s.state === "set");
  const inherited = states.find((s) => s.state === "inherited");
  const state = anySet ? "set" : inherited ? "inherited" : "unset";
  const group = keys.join(",");
  const hideUnused = useContext(HideUnused);

  const run = (change: StyleChange) => {
    setError(ctx.apply(change, `Style ${label}`, group));
  };

  if (hideUnused && state === "unset" && !keys.some((k) => ctx.mixed(k))) return null;

  return (
    <div className="si-row" data-state={state} data-wide={wide ? "" : undefined}>
      <div className="si-label">
        <span className="si-name">{short ?? label}</span>
        {state === "inherited" && inherited?.source ? (
          <span className="si-state" title={`Inherited from ${TARGET_LABEL[inherited.source]}`}>
            from {TARGET_LABEL[inherited.source]}
          </span>
        ) : null}
        {keys.some((k) => ctx.mixed(k)) ? <span className="si-state">Mixed</span> : null}
        {state === "set" ? (
          <span className="si-dot" role="img" aria-label={`Set at ${TARGET_LABEL[ctx.target]}`} />
        ) : null}
      </div>
      <div className="si-control">{children({ run, setError })}</div>
      {anySet ? (
        <button
          type="button"
          className="si-reset"
          aria-label={`Reset ${label.toLowerCase()}`}
          title={`Reset at ${TARGET_LABEL[ctx.target]}`}
          onClick={() => run({ unset: keys.filter((_, i) => states[i]?.state === "set") })}
        >
          <RotateCcw size={12} strokeWidth={1.75} aria-hidden />
        </button>
      ) : (
        <span className="si-reset-slot" />
      )}
      {error ? (
        <p className="si-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const one = (key: StyleKey, value: unknown): StyleChange => ({
  set: { [key]: value } as StyleProps,
});
const clear = (key: StyleKey): StyleChange => ({ unset: [key] });

// ── length (+ tokens) ─────────────────────────────────────────────────────────

export const SPACE_RULES: LengthRules = { schema: SpaceValueSchema };
export const SIZE_RULES: LengthRules = { schema: LengthSchema, allowAuto: false };
export const RADIUS_RULES: LengthRules = {
  schema: RadiusValueSchema,
  units: ["px", "%", "rem"],
};

type TokenRef = { token: string };
const isTokenRef = (v: unknown): v is TokenRef =>
  typeof v === "object" && v !== null && typeof (v as TokenRef).token === "string";

/** Length input with optional token picker. Token names are shown instead of raw values. */
export function LengthInput({
  label,
  value,
  inherited,
  rules,
  tokenGroup,
  placeholder,
  effective,
  onCommit,
  onError,
}: {
  label: string;
  /** Set at this target. */
  value: LengthValue | TokenRef | undefined;
  /** Value inherited from a wider target (shown as placeholder). */
  inherited?: unknown;
  rules: LengthRules;
  tokenGroup?: Extract<TokenGroup, "space" | "radius">;
  placeholder?: string;
  /** The value on the canvas, shown while nothing is set. */
  effective?: string | undefined;
  onCommit: (v: LengthValue | TokenRef | undefined) => void;
  onError: (m: string | null) => void;
}) {
  const { dna } = useStyleCtx();
  const [forceCustom, setForceCustom] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const tokens = tokenGroup ? listTokens(dna, tokenGroup) : [];
  const token = isTokenRef(value) ? value : undefined;
  const showToken = token !== undefined && !forceCustom;
  const inheritedText = isTokenRef(inherited)
    ? (tokenName(inherited) ?? "")
    : formatLength(inherited as LengthValue | undefined);

  return (
    <div className="si-pair">
      {showToken ? (
        <input
          className="input si-input si-token"
          aria-label={label}
          value={tokenName(token) ?? ""}
          readOnly
        />
      ) : (
        <DraftInput<LengthValue>
          label={label}
          value={isTokenRef(value) ? undefined : value}
          placeholder={placeholder ?? (inheritedText || effective || "")}
          inputRef={inputRef}
          inputMode="text"
          toText={formatLength}
          parse={(t) => parseLength(t, rules)}
          step={(t, d, s) => stepLength(t || inheritedText || effective || "", d, s, rules)}
          onCommit={(v) => onCommit(v)}
          onError={onError}
        />
      )}
      {tokens.length > 0 ? (
        <select
          className="input si-select si-tokenpick"
          aria-label={`${label} token`}
          value={showToken && token ? token.token : ""}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "") {
              setForceCustom(true);
              queueMicrotask(() => inputRef.current?.focus());
              return;
            }
            setForceCustom(false);
            onError(null);
            onCommit({ token: v });
          }}
        >
          <option value="">{token ? "Custom value" : "Token"}</option>
          {tokens.map((t) => (
            <option key={t.path} value={t.path}>
              {t.key} ({t.detail})
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

/** Property row for a single length / token property. */
export function LengthRow({
  label,
  short,
  prop,
  rules,
  tokenGroup,
}: {
  label: string;
  short?: string;
  prop: StyleKey;
  rules: LengthRules;
  tokenGroup?: Extract<TokenGroup, "space" | "radius">;
}) {
  const ctx = useStyleCtx();
  const r = ctx.resolve(prop);
  return (
    <PropRow label={label} {...(short ? { short } : {})} keys={[prop]}>
      {(h) => (
        <LengthInput
          label={label}
          value={r.state === "set" ? (r.value as LengthValue | TokenRef) : undefined}
          inherited={r.state === "inherited" ? r.value : undefined}
          rules={rules}
          {...(tokenGroup ? { tokenGroup } : {})}
          effective={ctx.effective(prop)}
          onCommit={(v) => h.run(v === undefined ? clear(prop) : one(prop, v))}
          onError={h.setError}
        />
      )}
    </PropRow>
  );
}

// ── numbers ───────────────────────────────────────────────────────────────────

export function NumberRow({
  label,
  short,
  prop,
  rules,
  step = 1,
  unit,
  scale = 1,
}: {
  label: string;
  short?: string;
  prop: StyleKey;
  rules: NumberRules;
  step?: number;
  unit?: string;
  /** Display = stored * scale (opacity is stored 0..1, shown 0..100). */
  scale?: number;
}) {
  const ctx = useStyleCtx();
  const r = ctx.resolve(prop);
  const show = (n: number) => String(Number((n * scale).toFixed(4)));
  const live = ctx.effective(prop);
  const seen =
    r.state === "inherited"
      ? show(r.value as number)
      : live && Number.isFinite(Number(live))
        ? show(Number(live))
        : (live ?? "");
  return (
    <PropRow label={label} {...(short ? { short } : {})} keys={[prop]}>
      {(h) => (
        <div className="si-pair">
          <DraftInput<number>
            label={label}
            value={r.state === "set" ? (r.value as number) : undefined}
            placeholder={seen}
            inputMode="decimal"
            toText={show}
            parse={(t) => {
              const p = parseNumber(t, rules);
              return p.ok ? { ok: true, value: Number((p.value / scale).toFixed(4)) } : p;
            }}
            step={(t, d, s) => {
              const p = stepNumber(t || seen, d, s, step, rules);
              return p.ok ? { ok: true, value: Number((p.value / scale).toFixed(4)) } : p;
            }}
            onCommit={(v) => h.run(v === undefined ? clear(prop) : one(prop, v))}
            onError={h.setError}
          />
          {unit ? <span className="si-unit">{unit}</span> : null}
        </div>
      )}
    </PropRow>
  );
}

// ── enums ─────────────────────────────────────────────────────────────────────

export interface Option {
  value: string;
  label: string;
}

export function EnumRow({
  label,
  short,
  prop,
  options,
}: {
  label: string;
  short?: string;
  prop: StyleKey;
  options: Option[];
}) {
  const ctx = useStyleCtx();
  const r = ctx.resolve(prop);
  const text = (v: unknown) => options.find((o) => o.value === String(v))?.label ?? String(v);
  return (
    <PropRow label={label} {...(short ? { short } : {})} keys={[prop]}>
      {(h) => (
        <select
          className="input si-select"
          aria-label={label}
          value={r.state === "set" && r.value !== undefined ? String(r.value) : ""}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "") return h.run(clear(prop));
            const orig = options.find((o) => o.value === v);
            h.run(one(prop, prop === "fontWeight" && orig ? Number(v) : v));
          }}
        >
          <option value="">
            {ctx.mixed(prop)
              ? "Mixed"
              : r.state === "inherited"
                ? `Inherited (${text(r.value)})`
                : text(ctx.effective(prop) ?? "")}
          </option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </PropRow>
  );
}

export const opts = (values: string[]): Option[] =>
  values.map((v) => ({ value: v, label: v.replace(/-/g, " ") }));

// ── token select (text style, font, shadow) ───────────────────────────────────

export function TokenRow({
  label,
  short,
  prop,
  group,
  extra,
}: {
  label: string;
  short?: string;
  prop: StyleKey;
  group: TokenGroup;
  /** Non-token literal choices, e.g. `none` for shadows. */
  extra?: Option[];
}) {
  const ctx = useStyleCtx();
  const r = ctx.resolve(prop);
  const tokens = listTokens(ctx.dna, group);
  const encode = (v: unknown) => (isTokenRef(v) ? v.token : v === undefined ? "" : String(v));
  const name = (v: unknown) => (isTokenRef(v) ? (tokenName(v) ?? "") : String(v));
  return (
    <PropRow label={label} {...(short ? { short } : {})} keys={[prop]}>
      {(h) => (
        <select
          className="input si-select"
          aria-label={label}
          value={r.state === "set" ? encode(r.value) : ""}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "") return h.run(clear(prop));
            const literal = extra?.find((o) => o.value === v);
            h.run(one(prop, literal ? v : { token: v }));
          }}
        >
          <option value="">{r.state === "inherited" ? `Inherited (${name(r.value)})` : ""}</option>
          {extra?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
          {tokens.map((t) => (
            <option key={t.path} value={t.path}>
              {t.key} ({t.detail})
            </option>
          ))}
        </select>
      )}
    </PropRow>
  );
}

// ── colour ────────────────────────────────────────────────────────────────────

type ColorVal = string | TokenRef;
const OPACITY: NumberRules = { min: 0, max: 100, int: true };

/** Accepts `#abc`, `abc`, `#aabbcc`, `#aabbccdd` and `transparent`; validated by the document schema. */
export function parseColor(
  input: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const t = input.trim();
  const text = /^[0-9a-fA-F]{3,8}$/.test(t)
    ? `#${t}`
    : t.toLowerCase() === "transparent"
      ? "transparent"
      : t;
  return ColorValueSchema.safeParse(text).success && typeof text === "string"
    ? { ok: true, value: text }
    : { ok: false, error: "Use a hex colour such as #3d5afe, or pick a token." };
}

export function ColorPicker({
  label,
  value,
  inherited,
  onPick,
  onError,
}: {
  label: string;
  value: ColorVal | undefined;
  inherited?: unknown;
  onPick: (v: ColorVal) => void;
  onError: (m: string | null) => void;
}) {
  const { dna } = useStyleCtx();
  const tokens = useMemo(() => listTokens(dna, "color"), [dna]);
  const current = value ?? (inherited as ColorVal | undefined);
  const currentToken = isTokenRef(current) ? current.token : undefined;
  const display =
    current === undefined ? "None" : isTokenRef(current) ? (tokenName(current) ?? "") : current;
  const solid = isTokenRef(current)
    ? tokens.find((t) => t.path === current.token)?.swatch
    : current;
  const parts = splitAlpha(solid);
  const nodes = useEditor((s) => s.doc.nodes);
  const own = useMemo(
    () =>
      designColours(
        nodes,
        tokens.map((t) => t.swatch ?? ""),
      ),
    [nodes, tokens],
  );
  /** A new colour keeps the opacity that was set. */
  const pickSolid = (base: string) => {
    onError(null);
    onPick(withAlpha(base, parts?.opacity || 100));
  };
  const pickFromScreen = async () => {
    const Dropper = (window as unknown as { EyeDropper: new () => EyeDropperApi }).EyeDropper;
    try {
      const { sRGBHex } = await new Dropper().open();
      pickSolid(sRGBHex);
    } catch {
      // Cancelled with Escape.
    }
  };
  return (
    <div className="si-color">
      <fieldset className="si-swatches" aria-label={`${label} tokens`}>
        {tokens.map((t) => (
          <button
            key={t.path}
            type="button"
            className="si-swatch"
            style={{ background: t.swatch }}
            aria-label={t.key}
            aria-pressed={value !== undefined && currentToken === t.path}
            title={`${t.key} ${t.detail}`}
            onClick={() => {
              onError(null);
              onPick({ token: t.path });
            }}
          />
        ))}
        <button
          type="button"
          className="si-swatch si-swatch-none"
          aria-label="transparent"
          aria-pressed={value === "transparent"}
          title="transparent"
          onClick={() => {
            onError(null);
            onPick("transparent");
          }}
        />
      </fieldset>
      {own.length ? (
        <fieldset className="si-swatches" aria-label={`${label}: colours in this design`}>
          {own.map((c) => (
            <button
              key={c}
              type="button"
              className="si-swatch"
              style={{ background: c }}
              aria-label={c}
              aria-pressed={value === c}
              title={c}
              onClick={() => {
                onError(null);
                onPick(c);
              }}
            />
          ))}
        </fieldset>
      ) : null}
      <div className="si-pair">
        {/* The system picker brings the spectrum, and on most platforms an eyedropper. */}
        <input
          type="color"
          className="color-well"
          aria-label={`${label} picker`}
          value={parts?.base ?? "#000000"}
          onChange={(e) => pickSolid(e.target.value)}
        />
        {"EyeDropper" in window ? (
          <IconButton
            icon={Pipette}
            label={`Pick ${label.toLowerCase()} from the screen`}
            onPress={() => void pickFromScreen()}
          />
        ) : null}
        <DraftInput<string>
          label={`${label} custom value`}
          value={typeof value === "string" ? value : undefined}
          placeholder={display}
          toText={(v) => v}
          parse={parseColor}
          onCommit={(v) => v !== undefined && onPick(v)}
          onError={onError}
        />
        {parts ? (
          <div className="si-opacity">
            <DraftInput<number>
              label={`${label} opacity`}
              value={parts.opacity}
              inputMode="decimal"
              toText={(v) => `${v}%`}
              parse={(t) => parseNumber(t.replace("%", ""), OPACITY)}
              step={(t, d, s) => stepNumber(t.replace("%", ""), d, s, 1, OPACITY)}
              onCommit={(v) => v !== undefined && onPick(withAlpha(parts.base, v))}
              onError={onError}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ColorRow({
  label,
  short,
  prop,
}: {
  label: string;
  short?: string;
  prop: StyleKey;
}) {
  const ctx = useStyleCtx();
  const r = ctx.resolve(prop);
  return (
    <PropRow label={label} {...(short ? { short } : {})} keys={[prop]} wide>
      {(h) => (
        <ColorPicker
          label={label}
          value={r.state === "set" ? (r.value as ColorVal) : undefined}
          inherited={r.state === "inherited" ? r.value : undefined}
          onPick={(v) => h.run(one(prop, v))}
          onError={h.setError}
        />
      )}
    </PropRow>
  );
}
