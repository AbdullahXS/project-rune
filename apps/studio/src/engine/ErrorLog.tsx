import { useState, useSyncExternalStore } from "react";
import { getPlatform } from "../platform/index.ts";
import { Button, Dialog } from "../ui/primitives.tsx";
import { errorLog, reportError } from "./errors.ts";
import "./error-log.css";

/** The local error log. It leaves this device only when the person saves it. */
export function ErrorLog({ onClose }: { onClose: () => void }) {
  const entries = useSyncExternalStore(errorLog.subscribe, errorLog.entries);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    setProblem(null);
    const report = { app: "Rune", saved: new Date().toISOString(), entries };
    try {
      await getPlatform().files.save(
        new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
        "rune-error-log.json",
      );
    } catch (error) {
      setProblem(reportError(error, "error log").message);
    }
  };
  return (
    <Dialog title="Error log" isOpen onOpenChange={(open) => !open && onClose()}>
      {entries.length === 0 ? (
        <p>No errors</p>
      ) : (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area needs keyboard focus
        <ul className="error-log" tabIndex={0} aria-label="Errors">
          {entries.map((e) => (
            <li key={`${e.source}\n${e.name}\n${e.detail}`}>
              <span>{e.detail || e.name}</span>
              <small>
                {e.source}
                {e.count > 1 ? ` × ${e.count}` : ""}, {new Date(e.at).toLocaleString()}
              </small>
            </li>
          ))}
        </ul>
      )}
      {problem ? <p role="alert">{problem}</p> : null}
      <div className="dialog-actions">
        {entries.length > 0 ? (
          <>
            <Button onPress={() => errorLog.clear()}>Clear</Button>
            <Button onPress={() => void save()}>Save as file</Button>
          </>
        ) : null}
        <Button variant="primary" onPress={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}
