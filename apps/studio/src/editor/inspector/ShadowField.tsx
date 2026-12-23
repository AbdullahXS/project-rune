/** A brand shadow, none, or the element's own layers. */
import type { StyleProps } from "@rune/document";
import { Plus, X } from "lucide-react";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { splitAlpha, withAlpha } from "./colour-value.ts";
import { DraftInput } from "./DraftInput.tsx";
import { PropRow, type RowApi } from "./fields.tsx";
import { useStyleCtx } from "./style-context.tsx";
import { listTokens, tokenName } from "./tokens-list.ts";
import { parseNumber, stepNumber } from "./units.ts";

type Shadow = NonNullable<StyleProps["boxShadow"]>;
type Layer = Extract<Shadow, unknown[]>[number];

const OWN = "own";
const MAX_LAYERS = 6;
const FIRST: Layer = { x: 0, y: 4, blur: 12, spread: 0, color: "#00000033" };
const SIDES = [
  ["x", "X", -200, 200],
  ["y", "Y", -200, 200],
  ["blur", "Blur", 0, 400],
  ["spread", "Spread", -200, 200],
] as const;

export function ShadowField() {
  const { dna, resolve } = useStyleCtx();
  const r = resolve("boxShadow");
  const tokens = listTokens(dna, "shadow");
  const value = r.value as Shadow | undefined;
  const name = (v: Shadow) =>
    v === "none" ? "none" : Array.isArray(v) ? "Custom" : (tokenName(v) ?? "");
  const key = (v: Shadow) => (v === "none" ? v : Array.isArray(v) ? OWN : v.token);
  /** The layers in effect, so "Custom" starts from what is already seen. */
  const layers = Array.isArray(value)
    ? value
    : value && value !== "none"
      ? dna.shadow[tokenName(value) ?? ""]
      : undefined;

  return (
    <PropRow label="Shadow" keys={["boxShadow"]}>
      {(h) => (
        <div className="si-shadow">
          <select
            className="input si-select"
            aria-label="Shadow"
            value={r.state === "set" && value ? key(value) : ""}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "") return h.run({ unset: ["boxShadow"] });
              const next: Shadow =
                v === "none" ? "none" : v === OWN ? (layers ?? [FIRST]) : { token: v };
              h.run({ set: { boxShadow: next } });
            }}
          >
            <option value="">
              {r.state === "inherited" && value ? `Inherited (${name(value)})` : ""}
            </option>
            <option value="none">none</option>
            {tokens.map((t) => (
              <option key={t.path} value={t.path}>
                {t.key} ({t.detail})
              </option>
            ))}
            <option value={OWN}>Custom</option>
          </select>
          {r.state === "set" && Array.isArray(value) ? <Layers layers={value} row={h} /> : null}
        </div>
      )}
    </PropRow>
  );
}

function Layers({ layers, row }: { layers: Layer[]; row: RowApi }) {
  const save = (next: Layer[]) => row.run({ set: { boxShadow: next } });
  const patch = (index: number, change: Partial<Layer>) =>
    save(layers.map((l, i) => (i === index ? { ...l, ...change } : l)));
  return (
    <>
      {layers.map((layer, i) => {
        const at = `Shadow ${i + 1}`;
        const paint = splitAlpha(layer.color) ?? { base: "#000000", opacity: 100 };
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: layers have no identity
          <fieldset key={i} className="si-layer" aria-label={at}>
            {SIDES.map(([side, label, min, max]) => (
              <div key={side} className="si-side">
                <DraftInput<number>
                  label={`${at} ${label.toLowerCase()}`}
                  value={layer[side]}
                  inputMode="decimal"
                  toText={String}
                  parse={(t) => parseNumber(t, { min, max })}
                  step={(t, d, s) => stepNumber(t, d, s, 1, { min, max })}
                  onCommit={(v) => patch(i, { [side]: v ?? 0 })}
                  onError={row.setError}
                />
                <span aria-hidden>{label}</span>
              </div>
            ))}
            <div className="si-pair si-layer-paint">
              <input
                type="color"
                className="color-well"
                aria-label={`${at} colour`}
                value={paint.base}
                onChange={(e) => patch(i, { color: withAlpha(e.target.value, paint.opacity) })}
              />
              <DraftInput<number>
                label={`${at} opacity`}
                value={paint.opacity}
                inputMode="decimal"
                toText={(v) => `${v}%`}
                parse={(t) => parseNumber(t.replace("%", ""), { min: 0, max: 100, int: true })}
                step={(t, d, s) =>
                  stepNumber(t.replace("%", ""), d, s, 1, { min: 0, max: 100, int: true })
                }
                onCommit={(v) => patch(i, { color: withAlpha(paint.base, v ?? 100) })}
                onError={row.setError}
              />
              <label className="si-check">
                <input
                  type="checkbox"
                  aria-label={`${at} inside`}
                  checked={layer.inset === true}
                  onChange={(e) => patch(i, { inset: e.target.checked })}
                />
                Inside
              </label>
              <IconButton
                icon={X}
                label={`Remove shadow ${i + 1}`}
                onPress={() =>
                  layers.length > 1
                    ? save(layers.filter((_, j) => j !== i))
                    : row.run({ set: { boxShadow: "none" } })
                }
              />
            </div>
          </fieldset>
        );
      })}
      {layers.length < MAX_LAYERS ? (
        <Button variant="ghost" onPress={() => save([...layers, FIRST])}>
          <Plus size={14} aria-hidden /> Add shadow
        </Button>
      ) : null}
    </>
  );
}
