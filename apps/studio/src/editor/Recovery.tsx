import { createId, loadDocument, type RuneDocument } from "@rune/document";
import { withRetry } from "@rune/engine/errors";
import { useEffect, useState } from "react";
import { navigate } from "../app/router.ts";
import { reportError } from "../engine/errors.ts";
import { getPlatform } from "../platform/index.ts";
import type { VersionInfo } from "../platform/types.ts";
import { Button } from "../ui/primitives.tsx";

/** The stored project cannot be read. What there is of it can be brought back. */
export function Recovery({
  id,
  raw,
  failure,
  backup,
}: {
  id: string;
  raw: unknown;
  failure: { reason: string; message: string };
  backup: RuneDocument | undefined;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  useEffect(() => {
    getPlatform()
      .versions.list(id)
      .then(setVersions, (error) => reportError(error, "earlier versions"));
  }, [id]);
  /** As a project of its own: the damaged data stays where it is. */
  const restore = async (doc: RuneDocument) => {
    setProblem(null);
    const copy = {
      ...doc,
      id: createId("d"),
      meta: { ...doc.meta, name: `${doc.meta.name.slice(0, 180)} (restored)` },
    };
    try {
      await withRetry(() => getPlatform().projects.put(copy));
      navigate({ name: "editor", id: copy.id });
    } catch (error) {
      setProblem(reportError(error, "restore project").message);
    }
  };
  const restoreVersion = async (version: VersionInfo) => {
    const read = loadDocument(
      await getPlatform()
        .versions.get(id, version.id)
        .catch(() => null),
    );
    if (read.ok) await restore(read.doc);
    else setProblem("This version cannot be read either.");
  };
  const download = () => {
    const blob = new Blob([JSON.stringify(raw, null, 2)], { type: "application/json" });
    void getPlatform().files.save(blob, `${id}-recovered.json`);
  };
  return (
    <div className="screen-center" role="alert">
      <div className="screen-card">
        <h1>This project could not be opened</h1>
        <p>
          {failure.message.replace(/\.$/, "")}. Your stored data has not been changed or
          overwritten.
        </p>
        {problem ? <p role="alert">{problem}</p> : null}
        <div className="row">
          {backup ? (
            <Button variant="primary" onPress={() => void restore(backup)}>
              Restore copy from {new Date(backup.meta.updatedAt).toLocaleString()}
            </Button>
          ) : null}
          <Button variant={backup ? "default" : "primary"} onPress={download}>
            Download raw data
          </Button>
          <Button onPress={() => navigate({ name: "home" })}>Back to projects</Button>
        </div>
        {versions.length > 0 ? (
          <>
            <h2>Earlier versions</h2>
            <ul className="recovery-versions">
              {versions.map((version) => (
                <li key={version.id}>
                  <Button variant="ghost" onPress={() => void restoreVersion(version)}>
                    {new Date(version.at).toLocaleString()}
                    {version.label ? ` · ${version.label}` : ""}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}
