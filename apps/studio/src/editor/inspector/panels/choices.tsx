/** A question with a few answers, for the guided level. Every answer writes ordinary styles. */
import type { StyleKey, StyleProps } from "@rune/document";
import { Segmented } from "../../../ui/primitives.tsx";
import { useStyleCtx } from "../style-context.tsx";

interface Choice {
  id: string;
  label: string;
  /** Style values this choice sets; an absent value is cleared. */
  set: Partial<Record<StyleKey, unknown>>;
}

/** One question with a handful of answers. Nothing is highlighted when the style is custom. */
export function Choices({
  label,
  keys,
  choices,
}: {
  label: string;
  keys: StyleKey[];
  choices: Choice[];
}) {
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

export const one = (key: StyleKey, list: [string, unknown][]): Choice[] =>
  list.map(([label, value]) => ({ id: label, label, set: { [key]: value } }));
