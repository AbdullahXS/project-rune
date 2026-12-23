/** What a state or a smaller screen changes, one line each, each with its own way back. */
import type { StyleTarget } from "@rune/document";
import { ArrowRight, RotateCcw } from "lucide-react";
import { IconAction } from "../../controls/index.tsx";
import { useEditorStore } from "../../store-context.tsx";
import { propLabel, valueText } from "../prop-label.ts";
import { type Difference, differences } from "../states/state-model.ts";
import { useStyleCtx } from "../style-context.tsx";
import { TARGET_LABEL } from "../style-target.ts";
import { listTokens } from "../tokens-list.ts";

function Value({ value }: { value: unknown }) {
  const { dna } = useStyleCtx();
  const token = typeof value === "object" && value ? (value as { token?: string }).token : null;
  const colour =
    typeof value === "string" && value.startsWith("#")
      ? value
      : token?.startsWith("color.")
        ? listTokens(dna, "color").find((t) => t.path === token)?.swatch
        : undefined;
  return (
    <span className="df-value">
      {colour ? <span className="df-swatch" style={{ background: colour }} /> : valueText(value)}
    </span>
  );
}

export function useDifferences(target: StyleTarget): Difference[] {
  const { node, nodes, viewport } = useStyleCtx();
  const all = nodes.map((n) => differences(n, target, viewport));
  const keys = new Set(all.flatMap((list) => list.map((d) => d.key)));
  return [...keys].map(
    (key) =>
      (nodes.indexOf(node) >= 0 ? all[nodes.indexOf(node)] : all[0])?.find((d) => d.key === key) ??
      all.flat().find((d) => d.key === key)!,
  );
}

export function Differences({ target }: { target: StyleTarget }) {
  const { nodes } = useStyleCtx();
  const store = useEditorStore();
  const list = useDifferences(target);
  const reset = (keys: readonly string[]) =>
    store.getState().dispatch(
      nodes.flatMap((n) => {
        const unset = keys.filter((k) => Object.hasOwn(n.style[target] ?? {}, k));
        return unset.length > 0
          ? [{ type: "node.updateStyle", params: { nodeId: n.id, target, unset } }]
          : [];
      }),
      { label: "Reset" },
    );
  if (list.length === 0) return null;
  return (
    <ul className="df" aria-label={`Changed in ${TARGET_LABEL[target]}`}>
      {list.map((d) => (
        <li key={d.key}>
          <span className="df-name">{propLabel(d.key)}</span>
          <Value value={d.from} />
          <ArrowRight size={11} strokeWidth={1.5} aria-hidden />
          <Value value={d.to} />
          <IconAction
            label={`Reset ${propLabel(d.key).toLowerCase()}`}
            icon={RotateCcw}
            onPress={() => reset([d.key])}
          />
        </li>
      ))}
      {list.length > 1 ? (
        <li>
          <button type="button" className="df-all" onClick={() => reset(list.map((d) => d.key))}>
            Reset all
          </button>
        </li>
      ) : null}
    </ul>
  );
}
