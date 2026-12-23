import type { VisualDNA } from "@rune/document";
import { applyDnaOperations } from "@rune/presets";
import { Download, Pencil, Trash2, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type BrandKit, getPlatform, type PlatformAdapter } from "../../platform/index.ts";
import { Button, Dialog, IconButton } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { portableFonts } from "./dna-model.ts";
import { ErrorLine, NameInput } from "./inputs.tsx";
import { createKit, kitFileName, parseKitFile, serializeKit, validKitDna } from "./kit-file.ts";
import { useDna } from "./use-dna.ts";

type Apply = ReturnType<typeof applyDnaOperations>;

const CHANGE_LABEL: Record<Apply["diff"][number]["change"], string> = {
  added: "Added",
  changed: "Changed",
  removed: "Removed",
  "kept-in-use": "Kept (in use)",
};

const show = (v: unknown): string => (v === undefined ? "" : JSON.stringify(v));

export function useKits(platform: PlatformAdapter) {
  const [kits, setKits] = useState<BrandKit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try {
      setKits(await platform.kits.list());
      setError(null);
    } catch (e) {
      console.error("Loading brand kits failed", e);
      setError("Brand kits could not be loaded from this browser's storage.");
      setKits([]);
    }
  }, [platform]);
  useEffect(() => void refresh(), [refresh]);
  return { kits, error, setError, refresh };
}

function ApplyDialog({
  kit,
  dna,
  onClose,
}: {
  kit: BrandKit;
  dna: VisualDNA;
  onClose: () => void;
}) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const [error, setError] = useState<string | null>(null);
  const portable = useMemo(() => portableFonts(dna, doc.assets), [doc.assets, dna]);
  const plan = useMemo(() => applyDnaOperations(doc, portable.dna), [doc, portable.dna]);
  const meaningful = plan.diff;

  const confirm = () => {
    const r = store.getState().dispatch(plan.ops, { label: `Apply brand kit ${kit.name}` });
    if (!r.ok) setError(r.error.message);
    else onClose();
  };

  return (
    <Dialog title={`Apply “${kit.name}”?`} isOpen onOpenChange={(o) => !o && onClose()} wide>
      {portable.missing.length > 0 ? (
        <p className="hint">
          This project does not have the font file for {portable.missing.join(", ")}. It will use an
          installed font with that name; upload the file under Fonts to fix this.
        </p>
      ) : null}
      {meaningful.length === 0 ? (
        <p>This project already matches the kit. Nothing would change.</p>
      ) : (
        <div className="dna-diff-wrap">
          <table className="dna-diff">
            <caption className="sr-only">Changes this kit makes</caption>
            <thead>
              <tr>
                <th scope="col">Token</th>
                <th scope="col">Change</th>
                <th scope="col">Now</th>
                <th scope="col">Kit</th>
              </tr>
            </thead>
            <tbody>
              {meaningful.map((d) => (
                <tr key={d.path} data-change={d.change}>
                  <th scope="row">{d.path}</th>
                  <td>{CHANGE_LABEL[d.change]}</td>
                  <td>
                    <code>{show(d.before)}</code>
                  </td>
                  <td>
                    <code>{show(d.after)}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint">
        Tokens that elements still use are kept, not removed. Applying is one undo step.
      </p>
      <ErrorLine message={error} />
      <div className="dialog-actions">
        <Button variant="ghost" onPress={onClose}>
          Cancel
        </Button>
        <Button variant="primary" isDisabled={plan.ops.length === 0} onPress={confirm}>
          Apply kit
        </Button>
      </div>
    </Dialog>
  );
}

export function KitsSection({ platform }: { platform?: PlatformAdapter }) {
  const adapter = useMemo(() => platform ?? getPlatform(), [platform]);
  const dna = useDna();
  const projectName = useEditor((s) => s.doc.meta.name);
  const { kits, error, setError, refresh } = useKits(adapter);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [applying, setApplying] = useState<{ kit: BrandKit; dna: VisualDNA } | null>(null);
  const [removing, setRemoving] = useState<BrandKit | null>(null);

  const fail = (e: unknown, what: string) => {
    console.error(what, e);
    setError(`${what}. Check that browser storage is available and not full.`);
  };

  const save = async () => {
    const kit = createKit(name.trim() || `${projectName} brand`, dna);
    try {
      await adapter.kits.put(kit);
      setName("");
      setNotice(`Saved “${kit.name}”.`);
      await refresh();
    } catch (e) {
      fail(e, "Could not save the brand kit");
    }
  };

  const rename = async (kit: BrandKit, next: string) => {
    try {
      await adapter.kits.put({
        ...kit,
        name: next.slice(0, 80),
        updatedAt: new Date().toISOString(),
      });
      await refresh();
    } catch (e) {
      fail(e, "Could not rename the brand kit");
    }
  };

  const exportKit = async (kit: BrandKit) => {
    const valid = validKitDna(kit);
    if (!valid.ok) return setError(valid.error);
    const blob = new Blob([serializeKit({ name: kit.name, dna: valid.dna })], {
      type: "application/json",
    });
    await adapter.files.save(blob, kitFileName(kit.name));
  };

  const importKit = async () => {
    setNotice(null);
    const file = await adapter.files.open([".runekit", "application/json"]);
    if (!file) return;
    // Reject by size before reading the whole file into memory.
    const parsed =
      file.size > 256 * 1024
        ? parseKitFile("", file.size)
        : parseKitFile(await file.text(), file.size);
    if (!parsed.ok) return setError(parsed.error);
    try {
      const kit = createKit(parsed.name, parsed.dna);
      await adapter.kits.put(kit);
      setError(null);
      setNotice(`Imported “${kit.name}”.`);
      await refresh();
    } catch (e) {
      fail(e, "Could not store the imported kit");
    }
  };

  const startApply = (kit: BrandKit) => {
    const valid = validKitDna(kit);
    if (!valid.ok) return setError(valid.error);
    setError(null);
    setApplying({ kit, dna: valid.dna });
  };

  const remove = async (kit: BrandKit) => {
    try {
      await adapter.kits.remove(kit.id);
      setRemoving(null);
      await refresh();
    } catch (e) {
      fail(e, "Could not delete the brand kit");
    }
  };

  return (
    <section className="dna-section" aria-labelledby="dna-kits">
      <header className="dna-section-head">
        <h3 id="dna-kits">Brand kits</h3>
        <Button onPress={() => void importKit()}>
          <Upload size={14} aria-hidden /> Import .runekit
        </Button>
      </header>
      <p className="hint">
        Save this project's design system as a kit, then apply it to any other project.
      </p>
      <form
        className="dna-save"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          className="input"
          aria-label="Brand kit name"
          placeholder={`${projectName} brand`}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" variant="primary">
          Save as brand kit
        </Button>
      </form>
      <ErrorLine message={error} />
      {notice ? (
        <p className="dna-notice" role="status">
          {notice}
        </p>
      ) : null}
      {kits === null ? (
        <p className="hint">Loading…</p>
      ) : kits.length === 0 ? (
        <p className="hint">No brand kits yet.</p>
      ) : (
        <ul className="dna-rows" aria-label="Saved brand kits">
          {kits.map((kit) => (
            <li key={kit.id} className="dna-row dna-row-kit">
              <Pencil size={13} className="dna-faint" aria-hidden />
              <NameInput
                label={`Kit name ${kit.name}`}
                value={kit.name}
                onError={setError}
                validate={(v) => (v.length === 0 ? "A kit needs a name." : null)}
                onCommit={(next) => void rename(kit, next)}
              />
              <span className="dna-card-meta">{new Date(kit.updatedAt).toLocaleDateString()}</span>
              <Button aria-label={`Apply brand kit ${kit.name}`} onPress={() => startApply(kit)}>
                Apply…
              </Button>
              <IconButton
                icon={Download}
                label={`Export ${kit.name} as .runekit`}
                onPress={() => void exportKit(kit)}
              />
              <IconButton
                icon={Trash2}
                label={`Delete brand kit ${kit.name}`}
                onPress={() => setRemoving(kit)}
              />
            </li>
          ))}
        </ul>
      )}
      {applying ? (
        <ApplyDialog kit={applying.kit} dna={applying.dna} onClose={() => setApplying(null)} />
      ) : null}
      {removing ? (
        <Dialog
          title={`Delete “${removing.name}”?`}
          isOpen
          onOpenChange={(o) => !o && setRemoving(null)}
        >
          <p>The kit is removed from this browser. Projects that used it are not changed.</p>
          <div className="dialog-actions">
            <Button variant="ghost" onPress={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button variant="danger" onPress={() => void remove(removing)}>
              Delete kit
            </Button>
          </div>
        </Dialog>
      ) : null}
    </section>
  );
}
