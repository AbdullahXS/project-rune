/** Text styles, each shown as it looks; and making, updating and leaving one. */
import type { Operation, StyleKey, StyleProps } from "@rune/document";
import { Check, ChevronDown, Plus, RefreshCw, Unlink } from "lucide-react";
import { useState } from "react";
import { IconAction, PopoverButton } from "../controls/index.tsx";
import { uniqueKey } from "../dna/dna-model.ts";
import { cssFamily } from "../dna/fonts-loader.ts";
import { tokenName } from "../inspector/tokens-list.ts";
import { loadFamily } from "./font-preview.ts";
import { weightName, weightOps } from "./fonts.ts";
import { TYPE_KEYS, type TypeCtx, typeOf } from "./use-type.ts";

const words = (key: string) => {
  const text = key.replace(/[-_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
};

/** Type properties set at this size on top of the text style. */
const ownKeys = (ctx: TypeCtx): StyleKey[] =>
  TYPE_KEYS.filter((k) => ctx.mixed(k) || ctx.resolve(k).state === "set");

function Styles({ ctx, close }: { ctx: TypeCtx; close: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const { dna } = ctx;
  const current = ctx.mixed("textStyle") ? undefined : tokenName(ctx.resolve("textStyle").value);
  const list = Object.entries(dna.text).sort(([, a], [, b]) => b.size - a.size);
  for (const [, t] of list) {
    const font = dna.font[t.font];
    if (font) loadFamily({ ...font, weights: font.weights }, true);
  }
  const done = (problem: string | null) => {
    setError(problem);
    if (!problem) close();
  };
  // Values set by hand would hide the style that is chosen.
  const wear = (key: string, label: string, ops: Operation[] = []) =>
    done(
      ctx.applyWith(
        ops,
        { set: { textStyle: { token: `text.${key}` } }, unset: [...TYPE_KEYS] },
        label,
        "textStyle",
      ),
    );
  const store = (key: string, label: string) => {
    const value = typeOf(ctx);
    if (!value) return;
    wear(key, label, [
      ...weightOps(dna, value.font, value.weight),
      { type: "token.upsert", params: { group: "text", key, value } },
    ]);
  };
  const detach = () => {
    const now = typeOf(ctx);
    if (!now) return;
    const set: StyleProps = {
      fontFamily: { token: `font.${now.font}` },
      fontSize: now.size,
      fontWeight: now.weight,
      lineHeight: now.lineHeight,
      letterSpacing: now.letterSpacing ?? 0,
      textTransform: now.transform ?? "none",
    };
    done(ctx.apply({ set, unset: ["textStyle"] }, "Detach style", "textStyle"));
  };
  const changed = ownKeys(ctx).length > 0;
  const isMixed = TYPE_KEYS.some((k) => ctx.mixed(k));

  return (
    <>
      <div className="tx-styles" role="listbox" aria-label="Text styles">
        {list.map(([key, t]) => {
          const font = dna.font[t.font];
          return (
            <button
              key={key}
              type="button"
              role="option"
              aria-selected={current === key}
              aria-label={words(key)}
              className="tx-style"
              onClick={() => wear(key, "Text style")}
            >
              <span
                style={{
                  ...(font && { fontFamily: cssFamily(font.family, font.fallback) }),
                  fontSize: Math.min(24, Math.max(11, 9 + t.size * 0.28)),
                  fontWeight: t.weight,
                  letterSpacing: `${t.letterSpacing ?? 0}em`,
                  textTransform: t.transform ?? "none",
                }}
              >
                {words(key)}
              </span>
              <small>
                {t.size} · {weightName(t.weight)}
              </small>
              {current === key ? <Check size={14} strokeWidth={1.75} aria-hidden /> : null}
            </button>
          );
        })}
      </div>
      {error ? (
        <p className="ct-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="tx-style-actions">
        <NewStyle
          isDisabled={isMixed}
          taken={dna.text}
          onMake={(key) => store(key, "New text style")}
        />
        {current ? (
          <>
            <IconAction
              label={`Update ${words(current)}`}
              icon={RefreshCw}
              isDisabled={!changed || isMixed}
              onPress={() => store(current, "Update text style")}
            />
            <IconAction label="Detach" icon={Unlink} isDisabled={isMixed} onPress={detach} />
          </>
        ) : null}
      </div>
    </>
  );
}

function NewStyle({
  taken,
  isDisabled,
  onMake,
}: {
  taken: Record<string, unknown>;
  isDisabled: boolean;
  onMake: (key: string) => void;
}) {
  const [name, setName] = useState("");
  return (
    <form
      className="tx-new"
      onSubmit={(e) => {
        e.preventDefault();
        if (!isDisabled) onMake(uniqueKey(taken, name.trim().toLowerCase() || "style"));
      }}
    >
      <input
        className="input"
        aria-label="New style name"
        placeholder="New style"
        value={name}
        maxLength={40}
        autoComplete="off"
        disabled={isDisabled}
        onChange={(e) => setName(e.target.value)}
      />
      <button
        type="submit"
        className="ct-icon"
        aria-label="Save as new style"
        disabled={isDisabled}
      >
        <Plus size={16} strokeWidth={1.5} aria-hidden />
      </button>
    </form>
  );
}

export function StyleButton({ ctx }: { ctx: TypeCtx }) {
  const [open, setOpen] = useState(0);
  const mixed = ctx.mixed("textStyle");
  const key = mixed ? undefined : tokenName(ctx.resolve("textStyle").value);
  const changed = key !== undefined && ownKeys(ctx).length > 0;
  return (
    <PopoverButton
      key={open}
      label="Text style"
      shows={`${mixed ? "Mixed" : key ? words(key) : "No style"}${changed ? " Edited" : ""}`}
      width={280}
      button={
        <>
          <span className="tx-font-name">{mixed ? "Mixed" : key ? words(key) : "No style"}</span>
          {changed ? <small className="tx-edited">Edited</small> : null}
          <ChevronDown size={12} aria-hidden />
        </>
      }
    >
      <Styles ctx={ctx} close={() => setOpen((n) => n + 1)} />
    </PopoverButton>
  );
}
