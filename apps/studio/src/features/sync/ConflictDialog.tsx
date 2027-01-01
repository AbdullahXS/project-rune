import { useEffect, useState } from "react";
import { copyPlace } from "../../api/server.ts";
import { getSyncEngine } from "../../sync/instance.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";

type Stage = "choose" | "confirm-cloud" | "working" | "kept-both" | "failed";

/**
 * Shown when the cloud changed while this project had unsynced local edits. Never resolves on its
 * own: the person picks, and "use cloud version" needs a second confirmation.
 */
export function ConflictDialog({
  projectId,
  projectName,
  isOpen,
  onClose,
  onResolved,
}: {
  projectId: string;
  projectName: string;
  isOpen: boolean;
  onClose: () => void;
  /** Called after a successful resolution once the dialog is dismissed. */
  onResolved: () => void;
}) {
  const [stage, setStage] = useState<Stage>("choose");
  const [message, setMessage] = useState("");
  const place = copyPlace();
  useEffect(() => {
    if (isOpen) setStage("choose");
  }, [isOpen]);

  const run = async (kind: "both" | "cloud") => {
    setStage("working");
    const engine = getSyncEngine();
    const r =
      kind === "both"
        ? await engine.keepBoth(projectId)
        : await engine.adoptCloudVersion(projectId);
    if (!r.ok) {
      setMessage(r.message);
      return setStage("failed");
    }
    if (kind === "both") setStage("kept-both");
    else {
      onClose();
      onResolved();
    }
  };

  return (
    <Dialog
      title={`This project changed in the ${place}`}
      isOpen={isOpen}
      onOpenChange={(o) => !o && stage !== "working" && onClose()}
    >
      {stage === "choose" || stage === "working" ? (
        <>
          <p>
            "{projectName}" has changes on this device and a newer version in the {place}. Nothing
            has been overwritten. Choose what to keep.
          </p>
          <div className="dialog-actions" style={{ flexWrap: "wrap" }}>
            <Button onPress={onClose} isDisabled={stage === "working"}>
              Decide later
            </Button>
            <Button
              variant="danger"
              onPress={() => setStage("confirm-cloud")}
              isDisabled={stage === "working"}
            >
              Use {place} version
            </Button>
            <Button
              variant="primary"
              onPress={() => void run("both")}
              isDisabled={stage === "working"}
            >
              {stage === "working" ? "Working…" : "Keep both"}
            </Button>
          </div>
          <p className="hint" style={{ marginTop: 12 }}>
            Keep both saves your version as a new project ("my changes") and replaces this one with
            the {place} version.
          </p>
        </>
      ) : null}
      {stage === "confirm-cloud" ? (
        <>
          <p>
            Your changes on this device will be discarded and replaced by the {place} version. This
            cannot be undone.
          </p>
          <div className="dialog-actions">
            <Button onPress={() => setStage("choose")}>Back</Button>
            <Button variant="danger" onPress={() => void run("cloud")}>
              Discard my changes
            </Button>
          </div>
        </>
      ) : null}
      {stage === "kept-both" ? (
        <>
          <p>
            Done. Your version was saved as a separate project named "{projectName} (my changes)",
            and this project now matches the {place}.
          </p>
          <div className="dialog-actions">
            <Button
              variant="primary"
              onPress={() => {
                onClose();
                onResolved();
              }}
            >
              Continue
            </Button>
          </div>
        </>
      ) : null}
      {stage === "failed" ? (
        <>
          <div className="notice" role="alert">
            {message} Nothing was changed.
          </div>
          <div className="dialog-actions">
            <Button onPress={onClose}>Close</Button>
            <Button variant="primary" onPress={() => setStage("choose")}>
              Try again
            </Button>
          </div>
        </>
      ) : null}
    </Dialog>
  );
}
