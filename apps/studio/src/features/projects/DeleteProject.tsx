/** Asks before a project goes: from this device, from the cloud, or from both. */
import { useState } from "react";
import { getPlatform } from "../../platform/index.ts";
import { dropLeftover } from "../../store/leftover.ts";
import { getSyncEngine } from "../../sync/instance.ts";
import type { ProjectRow } from "../../sync/status.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";

export function DeleteProject({
  row,
  onClose,
  onDeleted,
}: {
  row: ProjectRow;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { local, remote } = row;
  const [both, setBoth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cloud = remote && (both || !local);

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      // The cloud first: if that fails, nothing has been lost yet.
      if (cloud) {
        const r = await getSyncEngine().deleteCloudCopy(remote.id);
        if (!r.ok) {
          setError(r.message);
          return;
        }
      }
      if (local) {
        await getPlatform().projects.remove(local.id);
        dropLeftover(local.id);
      }
      onClose();
    } catch {
      setError("The project could not be deleted. Try again.");
    } finally {
      setBusy(false);
      onDeleted();
    }
  };

  return (
    <Dialog title="Delete project?" isOpen onOpenChange={(open) => !open && !busy && onClose()}>
      <p>
        “{row.name}” will be deleted from {local ? "this device" : "the cloud"}
        {local && cloud ? " and the cloud" : ""}.
        {cloud
          ? " You can bring it back from Recently deleted. If it is published, its address goes offline."
          : local?.cloud
            ? " The cloud copy stays."
            : " This cannot be undone."}
      </p>
      {local && remote ? (
        <label className="check-row">
          <input type="checkbox" checked={both} onChange={(e) => setBoth(e.target.checked)} />
          Delete the cloud copy too
        </label>
      ) : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="dialog-actions">
        <Button onPress={onClose} isDisabled={busy}>
          Cancel
        </Button>
        <Button variant="danger" onPress={() => void remove()} isDisabled={busy}>
          Delete
        </Button>
      </div>
    </Dialog>
  );
}
