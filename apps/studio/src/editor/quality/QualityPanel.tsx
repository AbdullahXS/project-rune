import type { Operation } from "@rune/document";
import type { Finding, Severity } from "@rune/quality";
import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import { memo, useCallback } from "react";
import { useStore } from "zustand";
import { Button } from "../../ui/primitives.tsx";
import { LayoutCheck } from "../layout-check/LayoutCheck.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Advice } from "./Advice.tsx";
import { Licences } from "./Licences.tsx";
import { componentOf, pageOf, RULE_LABEL, SEVERITY_LABEL } from "./model.ts";
import type { Monitor } from "./monitor.ts";
import { useMonitor } from "./use-monitor.ts";
import "./quality.css";

const ICON = { error: CircleAlert, warning: TriangleAlert, info: Info };

export default function QualityPanel() {
  const monitor = useMonitor();
  return monitor ? <Findings monitor={monitor} /> : <p className="hint">Loading checks…</p>;
}

function Findings({ monitor }: { monitor: Monitor }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const activePageId = useEditor((s) => s.activePageId);
  const selection = useEditor((s) => s.selection);
  const { findings, checked, error, measured } = useStore(monitor.state);
  const stale = checked?.doc !== doc || checked.pageId !== activePageId;

  const show = useCallback(
    (finding: Pick<Finding, "nodeId" | "pageId">) => {
      const state = store.getState();
      const nodeId = finding.nodeId;
      const pageId = finding.pageId ?? (nodeId ? pageOf(state.doc, nodeId) : null);
      const component = nodeId ? componentOf(state.doc, nodeId) : null;
      if (component) state.editComponent(component);
      else if (pageId && (pageId !== state.activePageId || state.componentId)) {
        state.setActivePage(pageId);
      }
      store.getState().select(nodeId ?? null);
    },
    [store],
  );
  const fix = useCallback(
    (ops: Operation[], label: string) => store.getState().dispatch(ops, { label }),
    [store],
  );

  return (
    <div className="qp">
      <Advice monitor={monitor} />
      <LayoutCheck />
      <p className="qp-status" role="status">
        {stale ? "Checking…" : findings.length === 0 ? "No problems" : ""}
      </p>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {!measured ? <p className="hint">Size checks did not run.</p> : null}
      <div className="qp-list" data-stale={stale || undefined} inert={stale}>
        {(["error", "warning", "info"] as Severity[]).map((severity) => {
          const items = findings.filter((f) => f.severity === severity);
          if (items.length === 0) return null;
          const Icon = ICON[severity];
          return (
            <section key={severity} aria-label={SEVERITY_LABEL[severity]}>
              <h3 data-severity={severity}>
                <Icon size={14} aria-hidden /> {SEVERITY_LABEL[severity]} ({items.length})
              </h3>
              <ul>
                {items.map((finding) => (
                  <Row
                    key={finding.id}
                    finding={finding}
                    current={Boolean(selection) && finding.nodeId === selection}
                    onShow={show}
                    onFix={fix}
                  />
                ))}
              </ul>
            </section>
          );
        })}
        <Licences onShow={(nodeId) => show({ nodeId })} />
      </div>
    </div>
  );
}

interface RowProps {
  finding: Finding;
  current: boolean;
  onShow: (finding: Finding) => void;
  onFix: (ops: Operation[], label: string) => void;
}

/** Findings arrive from the worker as new objects, so rows are compared by what they say. */
const Row = memo(
  function Row({ finding, current, onShow, onFix }: RowProps) {
    const label = RULE_LABEL[finding.rule];
    const { fix } = finding;
    return (
      <li data-rule={finding.rule}>
        <button
          type="button"
          className="qp-item"
          aria-current={current || undefined}
          onClick={() => onShow(finding)}
        >
          <strong>{label}</strong>
          <span>{finding.message}</span>
        </button>
        {fix ? (
          <Button
            aria-label={`Fix: ${label}`}
            onPress={() => onFix(fix, `Fix ${label.toLowerCase()}`)}
          >
            Fix
          </Button>
        ) : null}
      </li>
    );
  },
  (a, b) => a.current === b.current && JSON.stringify(a.finding) === JSON.stringify(b.finding),
);
