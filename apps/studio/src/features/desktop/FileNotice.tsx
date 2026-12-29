import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "../../ui/primitives.tsx";
import { projectFiles, useProjectFiles } from "./project-file.ts";
import "./project-file.css";

/** Says that a project could not be written to its file, wherever the person is. */
export function FileNotice() {
  const { files, problems, writing } = useProjectFiles();
  /** What was read already, by project: another problem of the same project is shown again. */
  const [read, setRead] = useState<Record<string, string>>({});
  // One that was solved in between is said again when it comes back.
  useEffect(() => {
    setRead((had) => Object.fromEntries(Object.entries(had).filter(([id]) => problems[id])));
  }, [problems]);
  const next = Object.entries(problems).find(([id, said]) => files[id] && read[id] !== said);
  if (!next) return null;
  const [id, said] = next;
  const file = files[id];
  return (
    <div className="file-notice" role="alert">
      <p>
        <strong>{file?.name} is not up to date</strong>
        <span>{said} Everything is saved in Rune.</span>
      </p>
      <Button
        isDisabled={writing !== null}
        onPress={() => void projectFiles.save(id).catch(() => {})}
      >
        {file?.now === "changed" ? "Replace it" : "Try again"}
      </Button>
      <Button variant="ghost" onPress={() => setRead({ ...read, [id]: said })}>
        Dismiss
      </Button>
    </div>
  );
}

/** Beside the app's own screens, so that it stays while they change. */
export function showFileNotice(): void {
  const place = document.createElement("div");
  document.body.append(place);
  createRoot(place).render(<FileNotice />);
}
