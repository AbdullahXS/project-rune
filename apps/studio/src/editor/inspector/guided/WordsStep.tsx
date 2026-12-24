/** What the words are (their role), in which letters, and how strongly they speak. */
import type { StyleKey } from "@rune/document";
import { CaseUpper, Italic, Underline } from "lucide-react";
import { IconToggle } from "../../controls/index.tsx";
import { cssFamily } from "../../dna/fonts-loader.ts";
import { GuidedText } from "../../text/GuidedText.tsx";
import { TYPE_KEYS } from "../../text/use-type.ts";
import { PropNumber } from "../../text/values.tsx";
import { type StyleCtx, useStyleCtx } from "../style-context.tsx";
import { tokenName } from "../tokens-list.ts";
import { Ask, Custom, useSwap } from "./parts.tsx";
import { RadioGrid } from "./RadioGrid.tsx";

const spoken = (key: string) => {
  const names: Record<string, string> = { h1: "Title", h2: "Heading", h3: "Small heading" };
  const text = names[key] ?? key.replace(/[-_]+/g, " ").replace(/([a-z])([A-Z\d])/g, "$1 $2");
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
};

function Role() {
  const ctx = useStyleCtx();
  const swap = useSwap();
  const now = ctx.mixed("textStyle") ? null : tokenName(ctx.resolve("textStyle").value);
  const list = Object.entries(ctx.dna.text)
    .sort(([, a], [, b]) => b.size - a.size)
    .slice(0, 9);
  return (
    <Ask title="Which role?">
      <RadioGrid label="Role" className="gd-roles">
        {list.map(([key, t]) => {
          const font = ctx.dna.font[t.font];
          return (
            // biome-ignore lint/a11y/useSemanticElements: a role written in its own letters
            <button
              key={key}
              type="button"
              role="radio"
              className="gd-role"
              aria-label={spoken(key)}
              aria-checked={now === key}
              onClick={() =>
                swap({ textStyle: { token: `text.${key}` } }, [...TYPE_KEYS], "Role", "role")
              }
            >
              <span
                data-look-skip
                style={{
                  ...(font && { fontFamily: cssFamily(font.family, font.fallback) }),
                  fontSize: Math.min(22, Math.max(12, 9 + t.size * 0.25)),
                  fontWeight: t.weight,
                }}
              >
                {spoken(key)}
              </span>
              <small>{t.size} px</small>
            </button>
          );
        })}
      </RadioGrid>
    </Ask>
  );
}

function Letters() {
  const ctx = useStyleCtx();
  const now = tokenName(ctx.resolve("fontFamily").value);
  const fonts = Object.entries(ctx.dna.font);
  if (fonts.length < 2) return null;
  return (
    <Ask title="Which letters?">
      <RadioGrid label="Font" className="gd-moods">
        {fonts.map(([key, font]) => (
          // biome-ignore lint/a11y/useSemanticElements: a font shown in itself
          <button
            key={key}
            type="button"
            role="radio"
            className="gd-font"
            aria-label={`${spoken(key)}, ${font.family}`}
            aria-checked={!ctx.mixed("fontFamily") && now === key}
            onClick={() =>
              ctx.apply({ set: { fontFamily: { token: `font.${key}` } } }, "Font", "fontFamily")
            }
          >
            <span data-look-skip style={{ fontFamily: cssFamily(font.family, font.fallback) }}>
              Ag
            </span>
            <span>{spoken(key)}</span>
          </button>
        ))}
      </RadioGrid>
    </Ask>
  );
}

const EMPHASIS = [
  ["fontStyle", "italic", "Italic", Italic],
  ["textDecoration", "underline", "Underlined", Underline],
  ["textTransform", "uppercase", "Capitals", CaseUpper],
] as const;

function Emphasis({ ctx }: { ctx: StyleCtx }) {
  return (
    <Ask title="Emphasis">
      <div className="gd-chips gd-named">
        {EMPHASIS.map(([key, on, label, icon]) => (
          <IconToggle
            key={key}
            label={label}
            icon={icon}
            isOn={!ctx.mixed(key) && ctx.effective(key) === on}
            onChange={(yes) =>
              ctx.apply(
                { set: { [key]: yes ? on : key === "fontStyle" ? "normal" : "none" } },
                label,
                key satisfies StyleKey,
              )
            }
          />
        ))}
      </div>
    </Ask>
  );
}

export function WordsStep() {
  const ctx = useStyleCtx();
  const words = ctx.nodes.every((n) => n.type !== "root");
  return (
    <>
      <GuidedText />
      {words ? <Emphasis ctx={ctx} /> : null}
      <Role />
      <Letters />
      <Custom step="words">
        <PropNumber
          ctx={ctx}
          prop="lineHeight"
          label="Line height"
          rules={{ min: 0.5, max: 4 }}
          step={0.05}
        />
        <PropNumber
          ctx={ctx}
          prop="letterSpacing"
          label="Letter spacing"
          unit="%"
          rules={{ min: -20, max: 100 }}
          scale={100}
          step={0.5}
        />
      </Custom>
    </>
  );
}
