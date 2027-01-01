import { loadDocument } from "@rune/document";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { useStore } from "zustand";
import { exportProject } from "../features/project-files.ts";
import { getPlatform } from "../platform/index.ts";
import { readLeftover, unkept } from "../store/leftover.ts";
import { Button } from "../ui/primitives.tsx";
import { withLeftover } from "./with-leftover.ts";
import "../features/desktop/project-file.css";

/** Work of an editor that was left could be stored nowhere. It stays until it is. */
export function UnsavedNotice() {
  const [next] = useStore(unkept);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const id = next?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: what was said is about one project
  useEffect(() => setSaid(""), [id]);
  // The app's window asks as well, like a page of the browser does.
  useEffect(() => {
    if (id) return getPlatform().beforeClose?.(async () => unkept.getState().length === 0);
  }, [id]);
  if (!id) return null;

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setSaid(await work().catch((e) => (e instanceof Error ? e.message : String(e))));
    setBusy(false);
  };
  const again = async () => {
    const stored = loadDocument(await getPlatform().projects.get(id));
    if (stored.ok) await withLeftover(stored.doc);
    return readLeftover(id) ? "It still could not be saved." : "";
  };
  const download = async () => {
    const left = readLeftover(id);
    if (left) await exportProject(left.doc);
    return "";
  };
  return (
    <div className="file-notice" role="alert">
      <p>
        <strong>Your last changes to {next.name} are not saved</strong>
        <span>{said || "Rune could not store them. They are lost when you close it."}</span>
      </p>
      <Button isDisabled={busy} onPress={() => void run(again)}>
        Try again
      </Button>
      <Button isDisabled={busy} onPress={() => void run(download)}>
        Download
      </Button>
    </div>
  );
}

let shown = false;
/** Beside the app's own screens, so that it stays while they change. */
export function showUnsavedNotice(): void {
  if (shown) return;
  shown = true;
  const place = document.createElement("div");
  document.body.append(place);
  createRoot(place).render(<UnsavedNotice />);
}
