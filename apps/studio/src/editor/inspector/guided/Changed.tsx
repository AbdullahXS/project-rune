/** One line about what the last choice changed, when it changed more than one thing. */
import type { StyleKey } from "@rune/document";
import { useEffect, useRef, useState } from "react";
import { useEditorStore } from "../../store-context.tsx";
import { propLabel, valueText } from "../prop-label.ts";
import { sameValues } from "../states/state-model.ts";
import { useStyleCtx } from "../style-context.tsx";
import { resolveStyleValue } from "../style-target.ts";

interface Line {
  key: string;
  value: string;
}

export function Changed() {
  const store = useEditorStore();
  const { node, target, viewport } = useStyleCtx();
  const [lines, setLines] = useState<Line[]>([]);
  const at = useRef({ node, target, viewport });
  at.current = { node, target, viewport };
  useEffect(() => {
    let start = store.getState().doc;
    return store.subscribe((state, before) => {
      if (state.doc === before.doc) return;
      const { id } = at.current.node;
      const past = state.history.past;
      // The same gesture going on replaces its own entry, so what stood before it stays.
      const goes =
        past.length === before.history.past.length &&
        past.at(-2) === before.history.past.at(-2) &&
        past.length > 0;
      if (!goes) start = before.doc;
      if (past.length < before.history.past.length || state.history.future.length > 0) {
        setLines([]);
        return;
      }
      const was = start.nodes[id];
      const now = state.doc.nodes[id];
      if (!was || !now) return;
      const read = (n: typeof now, key: StyleKey) =>
        resolveStyleValue(n.style, key, at.current.target, at.current.viewport).value;
      const keys = new Set(
        [was, now].flatMap((n) =>
          Object.values(n.style).flatMap((s) => Object.keys(s ?? {}) as StyleKey[]),
        ),
      );
      setLines(
        [...keys].flatMap((key) =>
          sameValues(read(was, key), read(now, key))
            ? []
            : [{ key: propLabel(key), value: valueText(read(now, key)) }],
        ),
      );
    });
  }, [store]);
  if (lines.length < 2) return null;
  return (
    <details className="gd-changed">
      <summary>
        Changed:{" "}
        {lines
          .slice(0, 2)
          .map((l) => l.key.toLowerCase())
          .join(", ")}
        {lines.length > 2 ? ` and ${lines.length - 2} more` : ""}
      </summary>
      <dl>
        {lines.map((l) => (
          <div key={l.key}>
            <dt>{l.key}</dt>
            <dd>{l.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
