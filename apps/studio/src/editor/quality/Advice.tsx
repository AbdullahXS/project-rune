/** The design score and what would raise it. Every change waits for a click. */
import { METRICS, type Metric } from "@rune/engine/score";
import type { Suggestion } from "@rune/engine/suggest";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { dismiss, dismissed } from "./dismissed.ts";
import { highlight } from "./highlight.ts";
import type { Monitor } from "./monitor.ts";
import { Preview } from "./Preview.tsx";

const LABEL: Record<Metric, string> = {
  alignment: "Alignment",
  spacing: "Spacing",
  hierarchy: "Hierarchy",
  contrast: "Contrast",
  harmony: "Colour",
  balance: "Balance",
  overflow: "Fit",
  legibility: "Legibility",
  collisions: "Overlaps",
  canvas: "Use of space",
  responsive: "Small screens",
};

const points = (value: number) => Math.round(value * 100);

export function Advice({ monitor }: { monitor: Monitor }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const checked = useStore(monitor.state, (s) => s.checked);
  const advice = useStore(monitor.state, (s) => s.advice);
  const turnedDown = useStore(dismissed, (s) => s.designs[doc.id]);
  const [preview, setPreview] = useState<Suggestion | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each finished check is worth a new score
  useEffect(() => monitor.advise(), [monitor, checked]);
  useEffect(() => () => highlight([]), []);

  if (!advice || advice.pageId !== pageId) return <p className="hint">Scoring…</p>;
  const stale = advice.doc !== doc;
  const shown = advice.suggestions.filter((s) => !turnedDown?.includes(s.id));
  const apply = (suggestion: Suggestion) => {
    highlight([]);
    setPreview(null);
    // The operations were worked out for this version of the design and no other.
    if (store.getState().doc !== advice.doc) return;
    store.getState().dispatch(suggestion.operations, { label: suggestion.reason });
  };

  return (
    <div className="qp-advice" data-stale={stale || undefined}>
      <details className="qp-score">
        <summary>
          <strong>{points(advice.score.overall)}</strong> Design score
        </summary>
        <dl>
          {METRICS.map((metric) => {
            const { score, reason } = advice.score.metrics[metric];
            return (
              <div key={metric} title={reason}>
                <dt>{LABEL[metric]}</dt>
                <dd>
                  <meter min={0} max={100} value={points(score)} aria-label={LABEL[metric]} />
                  <span>{points(score)}</span>
                </dd>
              </div>
            );
          })}
        </dl>
      </details>
      {shown.length > 0 ? (
        <section aria-label="Suggestions for the design">
          <h3>Improve</h3>
          <ul>
            {shown.map((suggestion) => (
              <li
                key={suggestion.id}
                data-suggestion={suggestion.metric}
                onPointerEnter={() => highlight(suggestion.nodeIds)}
                onPointerLeave={() => highlight([])}
                onFocus={() => highlight(suggestion.nodeIds)}
                onBlur={() => highlight([])}
              >
                <span>{suggestion.reason}</span>
                <Button
                  variant="ghost"
                  aria-label={`Preview: ${suggestion.reason}`}
                  isDisabled={stale}
                  onPress={() => {
                    highlight([]);
                    setPreview(suggestion);
                  }}
                >
                  Preview
                </Button>
                <Button
                  aria-label={`Apply: ${suggestion.reason}`}
                  isDisabled={stale}
                  onPress={() => apply(suggestion)}
                >
                  Apply
                </Button>
                <IconButton
                  icon={X}
                  label={`Dismiss: ${suggestion.reason}`}
                  onPress={() => {
                    highlight([]);
                    dismiss(doc.id, suggestion.id);
                  }}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {preview ? (
        <Preview
          doc={advice.doc}
          pageId={advice.pageId}
          suggestion={preview}
          onApply={() => apply(preview)}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </div>
  );
}
