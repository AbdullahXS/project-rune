/** What takes space on this device without being used, and its removal after one has seen it. */
import { loadDocument } from "@rune/document";
import { useCallback, useEffect, useState } from "react";
import { navigate } from "../app/router.ts";
import { reportError } from "../engine/errors.ts";
import { getPlatform } from "../platform/index.ts";
import { whileNotOpen } from "../sync/editor-lock.ts";
import { Button, Dialog } from "../ui/primitives.tsx";
import { AssetPicture } from "./AssetPicture.tsx";
import {
  type CleanUp,
  type CleanUpResult,
  choiceKey,
  type Damaged,
  freed,
  planCleanUp,
  runCleanUp,
} from "./clean-up.ts";
import { sizeText } from "./kinds.ts";
import "./assets.css";

const WHAT: Record<Damaged["kind"], (name: string) => string> = {
  project: (name) => `“${name}” cannot be read.`,
  backup: (name) => `The last good copy of “${name}” cannot be read.`,
  history: (name) => `The earlier versions of “${name}” cannot be read.`,
  kit: (name) => `The kit “${name}” cannot be read.`,
  record: (name) => `Part of what is kept in ${name} cannot be read.`,
};
const none = () => undefined;

export function CleanUpDialog({ onClose }: { onClose: () => void }) {
  const [plan, setPlan] = useState<CleanUp | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [result, setResult] = useState<CleanUpResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const look = useCallback(async () => {
    setPlan(null);
    try {
      const next = await planCleanUp(getPlatform());
      setPlan(next);
      setChosen(
        new Set(next.projects.flatMap((p) => p.removable.map((r) => choiceKey(p.id, r.asset.id)))),
      );
    } catch (error) {
      setProblem(reportError(error, "clean up").message);
    }
  }, []);
  useEffect(() => void look(), [look]);

  const go = async () => {
    setBusy(true);
    try {
      const done = await runCleanUp(getPlatform(), chosen);
      setResult(done);
      if (!done.ok) await look();
    } catch (error) {
      setProblem(reportError(error, "clean up").message);
    } finally {
      setBusy(false);
    }
  };

  const flip = (keys: string[], on: boolean) => {
    const next = new Set(chosen);
    for (const key of keys) {
      if (on) next.add(key);
      else next.delete(key);
    }
    setChosen(next);
  };

  const some = plan?.projects.filter((p) => p.removable.length > 0) ?? [];
  const kept = plan?.projects.flatMap((p) => p.kept.map((k) => ({ ...k, project: p.name }))) ?? [];
  return (
    <Dialog title="Clean up" isOpen wide onOpenChange={(open) => !open && onClose()}>
      <div className="cu stack">
        {problem ? (
          <p className="field-error" role="alert">
            {problem}
          </p>
        ) : result?.ok ? (
          <div role="status">
            <p>
              {result.bytes > 0
                ? `${sizeText(result.bytes)} freed`
                : `${result.assets} ${result.assets === 1 ? "file" : "files"} removed`}
            </p>
            {result.skipped.length > 0 ? (
              <p className="as-note">{`Left alone, as they changed meanwhile: ${result.skipped.join(", ")}`}</p>
            ) : null}
          </div>
        ) : !plan ? (
          <p className="hint" role="status">
            Looking through all projects…
          </p>
        ) : plan.damaged.length > 0 ? (
          <>
            <p>
              Nothing is removed while something here cannot be read: it could need one of the
              files.
            </p>
            <ul className="cu-damaged">
              {plan.damaged.map((d) => (
                <li key={`${d.kind} ${d.id}`}>
                  <span>
                    {d.newer
                      ? `“${d.name}” was made with a newer version of Rune.`
                      : WHAT[d.kind](d.name)}
                  </span>
                  <DamagedHelp damaged={d} onDone={() => void look()} />
                </li>
              ))}
            </ul>
          </>
        ) : plan.open ? (
          <p>A project is open in another tab. Close it, then look again.</p>
        ) : some.length === 0 ? (
          <p>Nothing to clean up</p>
        ) : (
          <div className="cu-list">
            {some.map((p) => {
              const keys = p.removable.map((r) => choiceKey(p.id, r.asset.id));
              const on = keys.filter((k) => chosen.has(k)).length;
              return (
                <section key={p.id} aria-label={p.name}>
                  <label className="cu-project">
                    <input
                      type="checkbox"
                      checked={on > 0}
                      ref={(el) => {
                        if (el) el.indeterminate = on > 0 && on < keys.length;
                      }}
                      onChange={(e) => flip(keys, e.target.checked)}
                    />
                    <strong>{p.name}</strong>
                  </label>
                  <ul>
                    {p.removable.map(({ asset, files }) => {
                      const key = choiceKey(p.id, asset.id);
                      return (
                        <li key={key}>
                          <label>
                            <input
                              type="checkbox"
                              checked={chosen.has(key)}
                              onChange={(e) => flip([key], e.target.checked)}
                            />
                            <span className="cu-thumb">
                              <AssetPicture asset={asset} resolve={none} />
                            </span>
                            <span className="as-name">{asset.name}</span>
                            <small>{sizeText(files.reduce((sum, f) => sum + f.bytes, 0))}</small>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
        {!result && some.some((p) => p.removable.some((r) => r.inVersions)) ? (
          <p className="as-note">Earlier automatic versions lose these unused files too.</p>
        ) : null}
        {plan && !result && kept.length > 0 ? (
          <details className="cu-kept">
            <summary>{`${kept.length} unused, but needed elsewhere`}</summary>
            <ul className="as-names">
              {kept.slice(0, 300).map((k) => (
                <li key={`${k.project} ${k.asset.id}`}>
                  <span>{k.asset.name}</span>
                  <small>{k.why}</small>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        <div className="dialog-actions">
          {plan?.open && !result ? <Button onPress={() => void look()}>Look again</Button> : null}
          <Button onPress={onClose}>{result?.ok || some.length === 0 ? "Close" : "Cancel"}</Button>
          {some.length > 0 && !result?.ok ? (
            <Button
              variant="danger"
              isDisabled={busy || chosen.size === 0}
              onPress={() => void go()}
            >
              {busy
                ? "Removing…"
                : plan && freed(plan, chosen) > 0
                  ? `Remove, ${sizeText(freed(plan, chosen))}`
                  : "Remove"}
            </Button>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}

/** The last good version of a damaged project, or a way to let go of a damaged copy. */
function DamagedHelp({ damaged, onDone }: { damaged: Damaged; onDone: () => void }) {
  const { kind, id, newer } = damaged;
  const [version, setVersion] = useState<{ at: string; doc: unknown } | null | undefined>();
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (kind !== "project" || newer) return;
    let live = true;
    void lastGood(id).then((v) => live && setVersion(v));
    return () => {
      live = false;
    };
  }, [kind, id, newer]);

  if (newer) return <small>Update Rune to clean up.</small>;

  if (kind === "project") {
    if (version === undefined) return null;
    if (!version)
      return <small>There is no earlier version. Delete it if you do not need it.</small>;
    return (
      <>
        <Button
          onPress={async () => {
            const loaded = loadDocument(version.doc);
            const free =
              loaded.ok &&
              (await whileNotOpen(async () => {
                await getPlatform().projects.put(loaded.doc);
              }, id));
            if (!free) return setNote("It is open in another tab.");
            navigate({ name: "editor", id });
          }}
        >
          {version.at
            ? `Open version of ${new Date(version.at).toLocaleString()}`
            : "Open last good copy"}
        </Button>
        {note ? <small role="alert">{note}</small> : null}
      </>
    );
  }
  if (kind !== "backup") return null;
  // The project itself is whole, so a new copy of it takes the place of the damaged one.
  return (
    <Button
      onPress={async () => {
        const loaded = loadDocument(await getPlatform().projects.get(id));
        if (!loaded.ok) return setNote("The project cannot be read either.");
        await getPlatform().backups.put(loaded.doc);
        onDone();
      }}
    >
      {note ?? "Copy it again"}
    </Button>
  );
}

/** The newest of the last good copy and the earlier versions that opens. */
async function lastGood(id: string): Promise<{ at: string; doc: unknown } | null> {
  const { backups, versions } = getPlatform();
  const backup = await backups.get(id).catch(() => undefined);
  if (loadDocument(backup).ok) return { at: "", doc: backup };
  for (const { id: versionId, at } of await versions.list(id).catch(() => [])) {
    const doc = await versions.get(id, versionId).catch(() => undefined);
    if (loadDocument(doc).ok) return { at, doc };
  }
  return null;
}
