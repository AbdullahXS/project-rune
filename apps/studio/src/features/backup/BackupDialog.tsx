import { useEffect, useRef, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { getPlatform } from "../../platform/index.ts";
import { StorageFullError } from "../../platform/types.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import {
  BACKUP_ENDING,
  type Backup,
  type Counted,
  makeBackup,
  type Restored,
  restoreBackup,
} from "./backup.ts";
import "./backup.css";

const size = (bytes: number) =>
  bytes < 1e6
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : bytes < 1e9
      ? `${Math.round(bytes / 1e6)} MB`
      : `${(bytes / 1e9).toFixed(1)} GB`;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Groups({ groups }: { groups: [title: string, lines: string[]][] }) {
  const filled = groups.filter(([, lines]) => lines.length > 0);
  if (filled.length === 0) return null;
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard has to reach it
    <dl tabIndex={0}>
      {filled.map(([title, lines]) => (
        <div key={title}>
          <dt>{title}</dt>
          {lines.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two projects may have one name
            <dd key={i}>{line}</dd>
          ))}
        </div>
      ))}
    </dl>
  );
}

/** Everything that was in the backup, in one of these lines. */
function Summary({ result }: { result: Restored }) {
  const things = (part: keyof Counted): string[] => {
    const { files, kits, records, settings } = result;
    return [
      files[part] ? count(files[part], "file") : "",
      kits[part] ? count(kits[part], "brand kit") : "",
      records[part] ? count(records[part], "saved item") : "",
      settings[part] ? count(settings[part], "setting") : "",
    ].filter(Boolean);
  };
  const { damagedVersions, missing } = result;
  const groups: [string, string[]][] = [
    ["Added", [...result.added, ...things("added")]],
    ["Different from yours, added beside it", result.copies],
    ["Here already, unchanged", [...result.stayed, ...things("stayed")]],
    [
      "Could not be read",
      [...result.damaged, ...(damagedVersions ? [count(damagedVersions, "earlier version")] : [])],
    ],
    ["Missing or damaged when the backup was made", missing],
  ];
  return (
    <>
      <p>
        {result.added.length + result.copies.length > 0
          ? `${count(result.added.length + result.copies.length, "project")} restored.`
          : "No project had to be restored."}
        {result.settings.added > 0 ? " Settings count from the next start." : ""}
      </p>
      <Groups groups={groups} />
    </>
  );
}

/** All projects into one file, and back. `onRestored`: the list of projects has changed. */
export default function BackupDialog({
  onClose,
  onRestored,
}: {
  onClose: () => void;
  onRestored?: () => void;
}) {
  const [working, setWorking] = useState<{ what: string; share: number } | null>(null);
  const [backup, setBackup] = useState<Backup | null>(null);
  const [result, setResult] = useState<Restored | null>(null);
  const [problem, setProblem] = useState("");
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  /** Somebody has clients and jobs on this computer. They are in a database that is not packed. */
  const [workspace, setWorkspace] = useState(false);
  useEffect(() => {
    getPlatform()
      .workspaceFolder?.kept()
      .then(setWorkspace)
      .catch((error) => reportError(error, "backup"));
  }, []);
  const showWorkspace = async () => {
    try {
      await getPlatform().workspaceFolder?.show();
    } catch (error) {
      reportError(error, "backup");
      setProblem("The folder could not be opened.");
    }
  };

  const run = async (
    what: string,
    work: (steps: { signal: AbortSignal; onStep: (share: number) => void }) => Promise<void>,
  ) => {
    const stop = new AbortController();
    job.current = stop;
    setProblem("");
    setResult(null);
    setWorking({ what, share: 0 });
    try {
      await work({
        signal: stop.signal,
        onStep: (share) => !stop.signal.aborted && setWorking({ what, share }),
      });
    } catch (error) {
      if (stop.signal.aborted) return;
      if (!(error instanceof StorageFullError)) reportError(error, "backup");
      setProblem(error instanceof Error ? error.message : "That did not work.");
    } finally {
      if (job.current === stop) setWorking(null);
    }
  };

  // Packing takes longer than a browser lets a click count, so saving is a click of its own.
  const make = () =>
    run("Packing", async (steps) => setBackup(await makeBackup(getPlatform(), steps)));
  const save = async () => {
    if (!backup) return;
    try {
      await getPlatform().files.save(backup.file, backup.name);
    } catch (error) {
      reportError(error, "backup");
      setProblem("The file could not be saved.");
    }
  };
  const restore = async () => {
    const file = await getPlatform().files.open([BACKUP_ENDING]);
    if (!file) return;
    setBackup(null);
    await run("Restoring", async (steps) => {
      try {
        const answer = await restoreBackup(getPlatform(), file, steps);
        if (answer.ok) setResult(answer);
        else setProblem(answer.message);
      } catch (error) {
        if (!steps.signal.aborted) throw error;
        setProblem("Stopped. What was restored by then stays.");
      } finally {
        // Also after a stop: what came back by then stays.
        onRestored?.();
      }
    });
  };

  const busy = working !== null;
  return (
    <Dialog title="Backup" isOpen onOpenChange={(open) => !open && onClose()} isDismissable={!busy}>
      <div className="backup">
        <section aria-labelledby="backup-make">
          <div>
            <h3 id="backup-make">Back up</h3>
            <p>
              {workspace
                ? "All projects and what belongs to them. "
                : "Everything on this device. "}
              Not in it: sign-ins and keys for online AI.
            </p>
          </div>
          {backup ? (
            <Button variant="primary" onPress={() => void save()}>
              Save {size(backup.file.size)}
            </Button>
          ) : (
            <Button isDisabled={busy} onPress={() => void make()}>
              Back up
            </Button>
          )}
        </section>
        {workspace ? (
          <section aria-labelledby="backup-workspace">
            <div>
              <h3 id="backup-workspace">Clients, jobs and deliveries</h3>
              <p>Not in the backup. Close Rune, then copy the folder "service" to another disk.</p>
            </div>
            <Button onPress={() => void showWorkspace()}>Show folder</Button>
          </section>
        ) : null}
        <section aria-labelledby="backup-restore">
          <div>
            <h3 id="backup-restore">Restore</h3>
            <p>Adds what is missing. Nothing here is replaced.</p>
          </div>
          <Button isDisabled={busy} onPress={() => void restore()}>
            Choose file…
          </Button>
        </section>
        {working ? (
          <div className="backup-working">
            <progress aria-label={working.what} value={working.share} />
            <Button onPress={() => job.current?.abort()}>Stop</Button>
          </div>
        ) : null}
        <div role="status" className="backup-said">
          {backup ? (
            <>
              <p>{count(backup.projects, "project")} packed.</p>
              <Groups groups={[["Missing or damaged on this device", backup.missing]]} />
            </>
          ) : null}
          {result ? <Summary result={result} /> : null}
        </div>
        {problem ? (
          <p role="alert" className="field-error">
            {problem}
          </p>
        ) : null}
      </div>
      <div className="dialog-actions">
        <Button isDisabled={busy} onPress={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}
