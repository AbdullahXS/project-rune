/** The easy level: a few large, labelled choices. Every control writes ordinary styles. */
import type { StyleKey, StyleProps } from "@rune/document";
import { Segmented } from "../../ui/primitives.tsx";
import { ColorRow } from "./fields.tsx";
import type { SectionId } from "./sections.ts";
import { useStyleCtx } from "./style-context.tsx";
import { listTokens } from "./tokens-list.ts";

interface Choice {
  id: string;
  label: string;
  /** Style values this choice sets; an absent value is cleared. */
  set: Partial<Record<StyleKey, unknown>>;
}

/** One question with a handful of answers. Nothing is highlighted when the style is custom. */
function Choices({ label, keys, choices }: { label: string; keys: StyleKey[]; choices: Choice[] }) {
  const ctx = useStyleCtx();
  const values = keys.map((k) => {
    const r = ctx.resolve(k);
    return r.state === "unset" ? undefined : r.value;
  });
  const current = choices.find((c) =>
    keys.every((k, i) => JSON.stringify(c.set[k]) === JSON.stringify(values[i])),
  );
  return (
    <div className="simple-row">
      <span className="field-label">{label}</span>
      <Segmented
        label={label}
        value={current?.id ?? ""}
        onChange={(id) => {
          const choice = choices.find((c) => c.id === id);
          if (!choice) return;
          const set = Object.fromEntries(
            Object.entries(choice.set).filter(([, v]) => v !== undefined),
          );
          const unset = keys.filter((k) => choice.set[k] === undefined);
          ctx.apply(
            {
              ...(Object.keys(set).length > 0 && { set: set as StyleProps }),
              ...(unset.length > 0 && { unset }),
            },
            `Style ${label}`,
            keys.join(","),
          );
        }}
        options={choices.map((c) => ({ id: c.id, label: c.label }))}
      />
    </div>
  );
}

const one = (key: StyleKey, list: [string, unknown][]): Choice[] =>
  list.map(([label, value]) => ({ id: label, label, set: { [key]: value } }));

const PADDING: StyleKey[] = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"];
const padding = (label: string, px: number | undefined): Choice => ({
  id: label,
  label,
  set: Object.fromEntries(PADDING.map((k) => [k, px])),
});

export function SimpleSections({ has }: { has: (id: SectionId) => boolean }) {
  const ctx = useStyleCtx();
  const shadows = listTokens(ctx.dna, "shadow");
  const soft = shadows[0];
  const strong = shadows.length > 1 ? shadows.at(-1) : undefined;
  return (
    <section className="panel-section" aria-label="Look">
      {has("typography") ? (
        <>
          <Choices
            label="Text size"
            keys={["fontSize"]}
            choices={one("fontSize", [
              ["Auto", undefined],
              ["S", 14],
              ["M", 18],
              ["L", 28],
              ["XL", 48],
            ])}
          />
          <Choices
            label="Weight"
            keys={["fontWeight"]}
            choices={one("fontWeight", [
              ["Auto", undefined],
              ["Regular", 400],
              ["Bold", 700],
            ])}
          />
          <Choices
            label="Align"
            keys={["textAlign"]}
            choices={one("textAlign", [
              ["Left", "left"],
              ["Center", "center"],
              ["Right", "right"],
            ])}
          />
          <ColorRow label="Colour" prop="color" />
        </>
      ) : null}
      {has("fill") ? <ColorRow label="Background" prop="backgroundColor" /> : null}
      {has("spacing") ? (
        <Choices
          label="Space inside"
          keys={PADDING}
          choices={[
            padding("Auto", undefined),
            padding("S", 8),
            padding("M", 24),
            padding("L", 64),
          ]}
        />
      ) : null}
      {has("border") ? (
        <Choices
          label="Corners"
          keys={["borderRadius"]}
          choices={one("borderRadius", [
            ["Square", 0],
            ["Soft", 8],
            ["Round", 999],
          ])}
        />
      ) : null}
      {has("effects") && soft ? (
        <Choices
          label="Shadow"
          keys={["boxShadow"]}
          choices={one("boxShadow", [
            ["None", undefined],
            ["Soft", { token: soft.path }],
            ...(strong ? [["Strong", { token: strong.path }] as [string, unknown]] : []),
          ])}
        />
      ) : null}
      {has("size") ? (
        <Choices
          label="Width"
          keys={["width"]}
          choices={one("width", [
            ["Auto", undefined],
            ["Half", "50%"],
            ["Full", "100%"],
          ])}
        />
      ) : null}
    </section>
  );
}
