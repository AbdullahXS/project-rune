import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { navigate } from "../../app/router.ts";
import { reportError } from "../../engine/errors.ts";
import { takeOpenedFile } from "../../platform/desktop.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { importProject } from "../project-files.ts";

/** In the app only: opens `.rune` files the system hands over. Renders nothing on web. */
export function OpenedFiles() {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauri()) return;
    let running: Promise<void> = Promise.resolve();
    const drain = async () => {
      for (let file = await takeOpenedFile(); file; file = await takeOpenedFile()) {
        if ("project" in file) {
          navigate({ name: "editor", id: file.project });
          continue;
        }
        const result = await importProject(file);
        if (result.ok) navigate({ name: "editor", id: result.id });
        else setError(`Could not open "${file.name}". ${result.message}`);
      }
    };
    const run = () => {
      running = running.then(drain).catch((cause) => {
        reportError(cause, "opening a file");
        setError("The file could not be opened. It may have been moved or is too large.");
      });
    };
    const unlisten = listen("rune://files-opened", run);
    run();
    return () => void unlisten.then((stop) => stop());
  }, []);

  return (
    <Dialog title="File not opened" isOpen={error !== null} onOpenChange={() => setError(null)}>
      <p>{error}</p>
      <div className="dialog-actions">
        <Button variant="primary" onPress={() => setError(null)}>
          Close
        </Button>
      </div>
    </Dialog>
  );
}
