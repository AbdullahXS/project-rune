/** Every place that shows a file, and another file there instead: seen in each place before it is done. */
import { type Asset, commit } from "@rune/document";
import { Check, Upload } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Checkbox, Button as RacButton } from "react-aria-components";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { importFile } from "../../features/assets/import.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { run } from "../commands.ts";
import { componentOf } from "../quality/model.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { ArtPreview } from "../vector/Preview.tsx";
import { ACCEPT, isMask } from "./asset-commands.ts";
import { PlaceThumb } from "./PlaceThumb.tsx";
import { type Place, placesOf, swapOps } from "./uses.ts";
import "./uses.css";

export function UsesDialog({ assetId, onClose }: { assetId: string; onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const mode = useEditor((s) => s.mode);
  const asset = doc.assets[assetId];
  const places = useMemo(() => placesOf(doc, assetId, mode), [doc, assetId, mode]);
  const [without, setWithout] = useState<ReadonlySet<string>>(new Set());
  const [uploaded, setUploaded] = useState<Asset | null>(null);
  const [nextId, setNextId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const others = useMemo(
    () => [
      ...(uploaded ? [uploaded] : []),
      ...Object.values(doc.assets).filter(
        (a) =>
          a.kind === asset?.kind &&
          a.id !== assetId &&
          !(a.kind === "image" && a.edit && doc.assets[a.edit.source]) &&
          !isMask(a.id, doc.assets),
      ),
    ],
    [doc.assets, asset, assetId, uploaded],
  );
  const next = others.find((a) => a.id === nextId);
  const chosen = places.filter((p) => !without.has(p.key));
  // The project as it would be, so each place shows the new picture with its own crop and size.
  const preview = useMemo(() => {
    const picked = places.filter((p) => !without.has(p.key));
    if (!next || picked.length === 0) return doc;
    const result = commit(doc, swapOps(doc, picked, next), { actor: "user" });
    return result.ok ? result.doc : doc;
  }, [doc, places, without, next]);
  const files = useMemo(
    () => ({ ...doc.assets, ...(uploaded && { [uploaded.id]: uploaded }) }),
    [doc.assets, uploaded],
  );
  const urls = useAssetUrls(files);
  const assetUrl = useCallback((id: string) => urls.get(id), [urls]);
  if (!asset) return null;

  const upload = async () => {
    const file = await getPlatform().files.open(ACCEPT[asset.kind]);
    if (!file) return;
    const result = await importFile(file);
    if (!result.ok) return setError(result.message);
    if (result.asset.kind !== asset.kind) return setError(`${file.name} is another kind of file.`);
    setError(null);
    setUploaded(result.asset);
    setNextId(result.asset.id);
  };
  const go = ({ use, pageId }: Place) => {
    const state = store.getState();
    if (use.at === "layer") state.openComposition(use.compositionId);
    if (use.at === "node") {
      const component = componentOf(doc, use.nodeId);
      if (component) state.editComponent(component);
      else if (pageId) state.setActivePage(pageId);
      store.getState().select(use.nodeId);
    }
    onClose();
  };
  const small = (a: Asset | undefined) =>
    a?.kind === "vector" ? (
      <ArtPreview asset={a} />
    ) : a && urls.get(a.id) && a.kind === "image" ? (
      <img src={urls.get(a.id)} alt="" />
    ) : null;

  return (
    <Dialog title={asset.name} isOpen wide onOpenChange={(open) => !open && onClose()}>
      {asset.kind === "font" ? null : (
        <section className="uses-next" aria-label="Replace with">
          <RacButton className="uses-pick" aria-label="Upload" onPress={() => void upload()}>
            <Upload size={16} strokeWidth={1.5} aria-hidden />
          </RacButton>
          {others.map((a) => (
            <RacButton
              key={a.id}
              className="uses-pick"
              aria-label={a.name}
              aria-pressed={a.id === nextId}
              onPress={() => setNextId(a.id === nextId ? null : a.id)}
            >
              {small(a)}
            </RacButton>
          ))}
        </section>
      )}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <ul className="uses-list" aria-label="Where used">
        {places.map((place) => (
          <li key={place.key}>
            {asset.kind === "font" ? null : (
              <Checkbox
                className="uses-check"
                aria-label={`Replace ${place.name}, ${place.where}`}
                isSelected={!without.has(place.key)}
                onChange={(on) => {
                  const set = new Set(without);
                  if (on) set.delete(place.key);
                  else set.add(place.key);
                  setWithout(set);
                }}
              >
                <span className="uses-box">
                  <Check size={12} strokeWidth={2.5} aria-hidden />
                </span>
              </Checkbox>
            )}
            {place.use.at === "node" && place.pageId ? (
              <PlaceThumb
                doc={preview}
                pageId={place.pageId}
                nodeId={place.use.nodeId}
                assetUrl={assetUrl}
              />
            ) : asset.kind === "font" ? null : (
              <span className="uses-thumb" aria-hidden>
                {small(next && !without.has(place.key) ? next : doc.assets[place.assetId])}
              </span>
            )}
            <span className="uses-name">
              <span>{place.name}</span>
              <small>{place.adjusted ? `${place.where}, adjusted` : place.where}</small>
            </span>
            {place.use.at === "node" || place.use.at === "layer" ? (
              <Button aria-label={`Show ${place.name}, ${place.where}`} onPress={() => go(place)}>
                Show
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {next && chosen.some((p) => p.adjusted) ? (
        <p className="uses-note">Adjustments are not carried over to the new picture.</p>
      ) : null}
      <div className="dialog-actions">
        <Button onPress={onClose}>{asset.kind === "font" ? "Done" : "Cancel"}</Button>
        {asset.kind === "font" ? null : (
          <Button
            variant="primary"
            isDisabled={!next || chosen.length === 0}
            onPress={() => {
              if (next && run(store, swapOps(doc, chosen, next), "Replace everywhere")) onClose();
            }}
          >
            {chosen.length === 1 ? "Replace in 1 place" : `Replace in ${chosen.length} places`}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
