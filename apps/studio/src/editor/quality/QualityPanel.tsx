import type { Finding, Severity } from "@rune/quality";
import { CircleAlert, Info, TriangleAlert, Wrench } from "lucide-react";
import { useStore } from "zustand";
import { Button } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { combineFixes, componentOf, pageOf, RULE_LABEL, SEVERITY_LABEL } from "./model.ts";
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
  const fixable = stale ? { ops: [], count: 0 } : combineFixes(doc, findings);

  const show = (finding: Finding) => {
    const state = store.getState();
    const nodeId = finding.nodeId;
    const pageId = finding.pageId ?? (nodeId ? pageOf(state.doc, nodeId) : null);
    const component = nodeId ? componentOf(state.doc, nodeId) : null;
    if (component) state.editComponent(component);
    else if (pageId && (pageId !== state.activePageId || state.componentId)) {
      state.setActivePage(pageId);
    }
    store.getState().select(nodeId ?? null);
  };

  return (
    <div className="qp">
      <p className="qp-status" role="status">
        {stale
          ? "Checking…"
          : findings.length === 0
            ? "No problems found."
            : `${findings.length} ${findings.length === 1 ? "thing" : "things"} to look at.`}
      </p>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {!measured ? (
        <p className="hint">Size and overflow checks could not run for this page.</p>
      ) : null}
      {fixable.count > 0 ? (
        <Button
          onPress={() =>
            store.getState().dispatch(fixable.ops, { label: `Fix ${fixable.count} problems` })
          }
        >
          <Wrench size={14} aria-hidden /> Fix all safe ({fixable.count})
        </Button>
      ) : null}
      <div className="qp-list" data-stale={stale || undefined}>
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
                  <li key={finding.id} data-rule={finding.rule}>
                    <button
                      type="button"
                      className="qp-item"
                      aria-current={finding.nodeId === selection && selection ? true : undefined}
                      onClick={() => show(finding)}
                    >
                      <strong>{RULE_LABEL[finding.rule]}</strong>
                      <span>{finding.message}</span>
                    </button>
                    {finding.fix ? (
                      <Button
                        aria-label={`Fix: ${RULE_LABEL[finding.rule]}`}
                        isDisabled={stale}
                        onPress={() =>
                          store.getState().dispatch(finding.fix!, {
                            label: `Fix ${RULE_LABEL[finding.rule].toLowerCase()}`,
                          })
                        }
                      >
                        Fix
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
