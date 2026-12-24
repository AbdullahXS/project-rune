/** Number fields and menus bound to style properties: real values, tokens and presets in one menu. */
import {
  isTokenRef,
  resolveToken,
  type StyleKey,
  type StyleProps,
  type TokenGroup,
} from "@rune/document";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { Menu, MenuItem } from "../../ui/primitives.tsx";
import { Named, NumberField, type Preset } from "../controls/index.tsx";
import { type StyleCtx, useStyleCtx } from "./style-context.tsx";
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

type Token = { token: string };
type Value = LengthValue | Token;

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** One value for several properties, "Mixed" when they differ. */
export function useValue(keys: readonly StyleKey[]) {
  const ctx = useStyleCtx();
  const states = keys.map((k) => ctx.resolve(k));
  const mixed =
    keys.some((k) => ctx.mixed(k)) || states.some((s) => !sameValue(s.value, states[0]?.value));
  const anySet = states.some((s) => s.state === "set");
  const seen = keys.map((k) => ctx.effective(k));
  const inherited = states[0]?.state === "inherited" ? states[0].value : undefined;
  const live = seen.every((v) => v === seen[0]) ? seen[0] : "Mixed";
  return {
    value: !mixed && states[0]?.state === "set" ? states[0].value : undefined,
    /** What to show while nothing is set here. */
    seen: mixed
      ? "Mixed"
      : isTokenRef(inherited)
        ? tokenName(inherited)
        : inherited !== undefined && typeof inherited !== "object"
          ? String(inherited)
          : live,
    anySet,
    keys: keys.filter((_, i) => states[i]?.state === "set"),
  };
}

export const toAll = (keys: readonly StyleKey[], value: unknown): StyleProps =>
  Object.fromEntries(keys.map((k) => [k, value])) as StyleProps;

/** A length for one or more properties. Design system values sit in its menu and can be typed. */
export function LengthField({
  label,
  keys,
  caption,
  rules,
  tokens,
  presets = [],
}: {
  label: string;
  keys: readonly StyleKey[];
  caption?: string | false;
  rules: LengthRules;
  tokens?: Extract<TokenGroup, "space" | "radius">;
  presets?: readonly Preset<LengthValue>[];
}) {
  const ctx = useStyleCtx();
  const [error, setError] = useState<string | null>(null);
  const { value, seen, keys: set } = useValue(keys);
  const list = tokens ? listTokens(ctx.dna, tokens) : [];
  const group = keys.join(",");
  const plain = (text: string) => {
    const token = list.find((t) => t.key === text.trim());
    return token ? String(resolveToken(ctx.dna, token.path)) : text;
  };
  return (
    <NumberField<Value>
      label={label}
      {...(caption !== undefined && { caption })}
      value={value as Value | undefined}
      effective={seen}
      error={error}
      toText={(v) => (isTokenRef(v) ? (tokenName(v) ?? "") : formatLength(v))}
      parse={(text) => {
        const token = list.find((t) => t.key === text.trim());
        return token ? { ok: true, value: { token: token.path } } : parseLength(text, rules);
      }}
      step={(text, dir, shift) =>
        stepLength(plain(text || (seen === "Mixed" ? "" : (seen ?? ""))), dir, shift, rules)
      }
      presets={[
        ...presets,
        ...list.map((t) => ({
          id: t.path,
          label: t.key,
          hint: t.detail,
          value: { token: t.path },
        })),
      ]}
      onReset={
        set.length > 0 ? () => setError(ctx.apply({ unset: set }, "Reset", group)) : undefined
      }
      onCommit={(v) =>
        setError(
          ctx.apply(
            v === undefined ? { unset: set } : { set: toAll(keys, v) },
            `Style ${label}`,
            group,
          ),
        )
      }
    />
  );
}

/** A plain number such as an order or a share of the free space. */
export function CountField({
  label,
  prop,
  caption,
  rules,
  presets = [],
  fallback,
}: {
  label: string;
  prop: StyleKey;
  caption?: string | false;
  rules: NumberRules;
  presets?: readonly Preset<number>[];
  /** Shown when the canvas has no number for it. */
  fallback?: string;
}) {
  const ctx = useStyleCtx();
  const [error, setError] = useState<string | null>(null);
  const { value, seen: live, keys: set } = useValue([prop]);
  const seen = live === "Mixed" || Number.isFinite(Number(live)) ? live : fallback;
  return (
    <NumberField<number>
      label={label}
      {...(caption !== undefined && { caption })}
      value={value as number | undefined}
      effective={seen}
      error={error}
      inputMode="decimal"
      toText={String}
      parse={(t) => parseNumber(t, rules)}
      step={(t, d, s) => stepNumber(t || seen || "0", d, s, 1, rules)}
      presets={presets}
      onReset={
        set.length > 0 ? () => setError(ctx.apply({ unset: set }, "Reset", prop)) : undefined
      }
      onCommit={(v) =>
        setError(
          ctx.apply(
            v === undefined ? { unset: set } : { set: { [prop]: v } as StyleProps },
            `Style ${label}`,
            prop,
          ),
        )
      }
    />
  );
}

export interface PickOption<T extends string> {
  id: T;
  label: string;
}

/** A menu that shows what is chosen, for choices too many for icons. */
export function PickField<T extends string>({
  label,
  value,
  options,
  onChange,
  caption = label,
}: {
  label: string;
  value: T | null;
  options: readonly PickOption<T>[];
  onChange: (value: T) => void;
  /** The visible name; false where the row above already says it. */
  caption?: string | false;
}) {
  const current = options.find((o) => o.id === value);
  const menu = (
    <Menu
      trigger={
        <RacButton className="ct-open pick" aria-label={`${label}: ${current?.label ?? "Mixed"}`}>
          <span className="pick-value">{current?.label ?? "Mixed"}</span>
          <ChevronDown size={12} strokeWidth={1.5} aria-hidden />
        </RacButton>
      }
    >
      {options.map((o) => (
        <MenuItem
          key={o.id}
          id={o.id}
          {...(o.id === value ? { icon: Check } : {})}
          onAction={() => onChange(o.id)}
        >
          {o.label}
        </MenuItem>
      ))}
    </Menu>
  );
  return caption === false ? menu : <Named label={caption}>{menu}</Named>;
}

/** `PickField` for a property whose values are keywords. */
export function KeywordField<T extends string>({
  label,
  prop,
  options,
  caption,
}: {
  label: string;
  prop: StyleKey;
  options: readonly PickOption<T>[];
  caption?: string | false;
}) {
  const ctx = useStyleCtx();
  const shown = keyword(ctx, prop);
  return (
    <PickField
      label={label}
      {...(caption !== undefined && { caption })}
      value={options.some((o) => o.id === shown) ? (shown as T) : null}
      options={options}
      onChange={(v) => ctx.apply({ set: { [prop]: v } as StyleProps }, `Style ${label}`, prop)}
    />
  );
}

/** What applies: the value set, or else what the browser made of it. */
export function keyword(ctx: StyleCtx, prop: StyleKey): string | undefined {
  if (ctx.mixed(prop)) return undefined;
  const { value } = ctx.resolve(prop);
  return typeof value === "string" ? value : computedKeyword(prop, ctx.effective(prop));
}

/** Browsers write some defaults their own way: newer ones say `flow-end` for `flex-end`. */
export function computedKeyword(prop: StyleKey, text: string | undefined): string | undefined {
  if (text === "normal") return prop === "justifyContent" ? "flex-start" : "stretch";
  return text?.replace(/^flow-(start|end)$/, "flex-$1");
}
