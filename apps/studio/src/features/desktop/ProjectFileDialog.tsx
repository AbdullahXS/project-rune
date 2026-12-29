import { useEffect, useState } from "react";
import { useEditor } from "../../editor/store-context.tsx";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { projectFiles, useProjectFiles } from "./project-file.ts";
import "./project-file.css";

/** Keeps the open project in a file of the person's choice as well. */
export default function ProjectFileDialog({ onClose }: { onClose: () => void }) {
  const id = useEditor((s) => s.doc.id);
  const { files, writing, problems } = useProjectFiles();
  const [failed, setFailed] = useState("");
  useEffect(() => void projectFiles.refresh().catch(() => {}), []);
  const file = files[id];
  const busy = writing === id;

  const run = async (work: () => Promise<unknown>) => {
    setFailed("");
    try {
      await work();
    } catch (error) {
      // The app answers with a sentence, not with an error.
      setFailed(error instanceof Error ? error.message : String(error));
    }
  };
  const problem = failed || problems[id];
  const state = busy
    ? "Saving"
    : !file
      ? ""
      : file.now === "changed"
        ? "This file was changed outside Rune. Saving replaces it."
        : file.now === "missing"
          ? "The file is not there. Saving makes it again."
          : file.version === null
            ? "Not saved yet"
            : "Rune keeps it up to date.";

  return (
    <Dialog title="Project file" isOpen onOpenChange={(open) => !open && onClose()}>
      <div className="project-file">
        {file ? (
          <p>
            <strong>{file.name}</strong>
            <span>{file.folder}</span>
          </p>
        ) : (
          <p>Keep this project in a file of your choice as well.</p>
        )}
        <p role="status">{state}</p>
        {problem ? (
          <p role="alert" className="field-error">
            {problem}
          </p>
        ) : null}
      </div>
      <div className="dialog-actions">
        {file ? (
          <>
            <Button isDisabled={busy} onPress={() => void run(() => projectFiles.forget(id))}>
              Stop
            </Button>
            <Button isDisabled={busy} onPress={() => void run(() => projectFiles.choose(id))}>
              Another file…
            </Button>
            <Button
              variant="primary"
              isDisabled={busy}
              onPress={() => void run(() => projectFiles.save(id))}
            >
              Save now
            </Button>
          </>
        ) : (
          <Button
            variant="primary"
            isDisabled={busy}
            onPress={() => void run(() => projectFiles.choose(id))}
          >
            Choose file…
          </Button>
        )}
      </div>
    </Dialog>
  );
}
