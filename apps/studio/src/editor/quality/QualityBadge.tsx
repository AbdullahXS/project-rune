import { useSyncExternalStore } from "react";
import { useEditorStore } from "../store-context.tsx";
import { useMonitorOwner } from "./use-monitor.ts";
import "./quality-badge.css";

const none = () => () => {};

/** Counts inside the top bar button that opens the quality panel. */
export function QualityBadge() {
  const monitor = useMonitorOwner(useEditorStore());
  const counts = useSyncExternalStore(monitor?.state.subscribe ?? none, () => {
    const findings = monitor?.state.getState().findings ?? [];
    const of = (severity: string) => findings.filter((f) => f.severity === severity).length;
    return `${of("error")}:${of("warning")}`;
  });
  const [errors = 0, warnings = 0] = counts.split(":").map(Number);
  return (
    <>
      {errors > 0 ? (
        <span className="qp-count" data-severity="error">
          {errors}
          <span className="qp-sr"> must fix</span>
        </span>
      ) : null}
      {warnings > 0 ? (
        <span className="qp-count" data-severity="warning">
          {warnings}
          <span className="qp-sr"> should fix</span>
        </span>
      ) : null}
    </>
  );
}
