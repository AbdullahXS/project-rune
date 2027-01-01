/** Missing files of the project, and files that are there more than once. */
import { type Asset, assetFiles } from "@rune/document";
import { useEffect, useMemo, useState } from "react";
import { offersServer } from "../../api/server.ts";
import { AssetPicture } from "../../assets/AssetPicture.tsx";
import { alike, mergeOps, type Seen, sameFiles } from "../../assets/duplicates.ts";
import { recallLooks } from "../../assets/index-db.ts";
import { bytesOf, KIND_NAMES, measureText, sizeText } from "../../assets/kinds.ts";
import { useMissing } from "../../assets/missing.ts";
import { makeThumbs } from "../../assets/thumbs.ts";
import { countUses } from "../../assets/used.ts";
import { tokenColour } from "../../create/svg.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { run } from "../commands.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { chooseFor, fromServer, showAgain } from "./fetch-missing.ts";
import { UsesDialog } from "./UsesDialog.tsx";

/** What the pictures of the project look like, read once for each file. */
function useSeen(assets: Record<string, Asset>, missing: ReadonlySet<string>) {
  const [seen, setSeen] = useState<ReadonlyMap<string, string | undefined>>(new Map());
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const control = new AbortController();
    void (async () => {
      const looks = await recallLooks();
      const now = new Map([...looks].map(([key, l]) => [key, l.hash]));
      if (control.signal.aborted) return;
      setSeen(new Map(now));
      const pictures = Object.values(assets).filter(
        (a) => a.kind === "image" && !missing.has(a.storage.sha256),
      );
      await makeThumbs(pictures, now, control.signal, (key, thumb, rest) => {
        now.set(key, thumb.hash);
        setLeft(rest);
        if (rest % 20 === 0) setSeen(new Map(now));
      });
      // Also when the last of them could not be read.
      if (control.signal.aborted) return;
      setSeen(new Map(now));
      setLeft(0);
    })();
    return () => control.abort();
  }, [assets, missing]);
  return { seen, left };
}

export default function FilesDialog({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const { missing, ready, again } = useMissing(doc.assets);
  const { seen, left } = useSeen(doc.assets, missing);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uses, setUses] = useState<string | null>(null);
  const [keep, setKeep] = useState<Record<string, string>>({});
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the colours count
  const resolve = useMemo(() => tokenColour(doc), [doc.dna.color]);
  const counts = useMemo(() => countUses(doc), [doc]);
  const gone = Object.values(doc.assets).filter((a) =>
    assetFiles(a).some((f) => missing.has(f.sha256)),
  );
  const groups = useMemo(() => {
    const same = sameFiles(doc);
    const known = new Set(same.flat().map((a) => a.id));
    const look = (sha: string): Seen | null => {
      const hash = seen.get(sha);
      const asset = Object.values(doc.assets).find(
        (a) => a.kind === "image" && a.storage.sha256 === sha,
      );
      if (!hash || asset?.kind !== "image") return null;
      return { hash, ratio: asset.storage.width / asset.storage.height };
    };
    const near = alike(doc, look).filter((g) => !g.every((a) => known.has(a.id)));
    return [
      ...same.map((assets) => ({ assets, near: false })),
      ...near.map((assets) => ({ assets, near: true })),
    ];
  }, [doc, seen]);

  const server = async () => {
    setBusy(true);
    const { got, message } = await fromServer(doc.id, gone, missing).catch(() => ({
      got: 0,
      message: "The server cannot be reached now.",
    }));
    setBusy(false);
    setNote(message ?? `${got} ${got === 1 ? "file" : "files"} back`);
    if (got > 0) showAgain(store);
    await again();
  };
  const merge = (assets: readonly Asset[], keepId: string) => {
    const ids = assets.map((a) => a.id);
    if (!run(store, mergeOps(doc, keepId, ids), "Keep one")) setNote("It could not be changed.");
  };

  return (
    <Dialog title="Files" isOpen wide onOpenChange={(open) => !open && onClose()}>
      {note ? (
        <p className="as-note" role="status">
          {note}
        </p>
      ) : null}
      {gone.length > 0 ? (
        <section className="fd" aria-label="Missing">
          <header>
            <h3>Missing</h3>
            {offersServer() ? (
              <Button isDisabled={busy} onPress={() => void server()}>
                {busy ? "Getting them…" : "Get from the server"}
              </Button>
            ) : null}
          </header>
          <ul>
            {gone.map((asset) => (
              <li key={asset.id}>
                <span className="cu-thumb">
                  <AssetPicture asset={asset} resolve={resolve} missing />
                </span>
                <span className="as-words">
                  <span>{asset.name}</span>
                  <small>
                    {[KIND_NAMES[asset.kind], measureText(asset), `${counts.get(asset.id) ?? 0}×`]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                <Button
                  aria-label={`Choose the file of ${asset.name}`}
                  onPress={async () => {
                    const { done, message } = await chooseFor(store, asset);
                    setNote(message);
                    if (done) await again();
                  }}
                >
                  Choose file
                </Button>
                {counts.get(asset.id) && asset.kind !== "font" ? (
                  <Button
                    aria-label={`Replace ${asset.name} everywhere`}
                    onPress={() => setUses(asset.id)}
                  >
                    Use another
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {groups.length > 0 ? (
        <section className="fd" aria-label="More than once">
          <header>
            <h3>More than once</h3>
          </header>
          {groups.map(({ assets, near }) => {
            const id = assets.map((a) => a.id).join(" ");
            const kept = keep[id] ?? assets[0]?.id ?? "";
            return (
              // biome-ignore lint/a11y/useSemanticElements: tiles, not a form
              <div key={id} className="fd-group" role="group" aria-label="Keep">
                <div className="fd-tiles">
                  {assets.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      aria-pressed={a.id === kept}
                      aria-label={`Keep ${a.name}`}
                      onClick={() => setKeep({ ...keep, [id]: a.id })}
                    >
                      <span className="asset-thumb" data-kind={a.kind}>
                        <AssetPicture asset={a} resolve={resolve} />
                      </span>
                      <span className="as-words">
                        <span>{a.name}</span>
                        <small>
                          {[near ? measureText(a) : "", bytesOf(a) ? sizeText(bytesOf(a)) : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </span>
                    </button>
                  ))}
                </div>
                <Button onPress={() => merge(assets, kept)}>
                  {near ? "Use this one everywhere" : "Keep one"}
                </Button>
              </div>
            );
          })}
        </section>
      ) : null}
      {left > 0 ? (
        <p className="hint fd-ok" role="status">
          {left === 1 ? "Comparing 1 picture…" : `Comparing ${left} pictures…`}
        </p>
      ) : ready && gone.length === 0 && groups.length === 0 ? (
        <p className="fd-ok">All files are here, each once</p>
      ) : null}
      {uses ? <UsesDialog assetId={uses} onClose={() => setUses(null)} /> : null}
      <div className="dialog-actions">
        <Button onPress={onClose}>Done</Button>
      </div>
    </Dialog>
  );
}
