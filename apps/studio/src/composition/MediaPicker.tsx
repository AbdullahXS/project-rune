/** Footage, sound and pictures of the project for a film, and new ones from a file. */
import type { Asset } from "@rune/document";
import { Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AssetPicture } from "../assets/AssetPicture.tsx";
import { placeInFilm } from "../assets/film-place.ts";
import { lengthText, sizeText } from "../assets/kinds.ts";
import { useMissing } from "../assets/missing.ts";
import { thumbFromFile } from "../assets/thumbs.ts";
import { WindowGrid } from "../assets/WindowGrid.tsx";
import { tokenColour } from "../create/svg.ts";
import { removeAssets } from "../editor/assets/asset-commands.ts";
import { fits, type Item, panelItems } from "../editor/assets/panel-list.ts";
import { FindField } from "../editor/panels/FindField.tsx";
import { reportError } from "../engine/errors.ts";
import { IMAGE_ACCEPT, importImage } from "../features/assets/import.ts";
import { importMedia, MEDIA_ACCEPT } from "../features/assets/media-import.ts";
import { Button, Dialog, IconButton } from "../ui/primitives.tsx";
import { useEditor, useSession } from "./context.tsx";

export type MediaKind = "video" | "audio" | "image";

const WORDS = {
  video: { title: "Footage", file: "Footage file" },
  audio: { title: "Sound", file: "Sound file" },
  image: { title: "Picture", file: "Picture file" },
} as const;
const SIZES = { tile: 132, ratio: 0.6, foot: 42, gap: 12, line: 44, heading: 0 };

export function MediaPicker({ kind, onClose }: { kind: MediaKind; onClose: () => void }) {
  const session = useSession();
  const doc = useEditor((s) => s.doc);
  const [query, setQuery] = useState("");
  const { missing } = useMissing(doc.assets);
  const resolve = useMemo(() => tokenColour(doc), [doc]);
  const [problem, setProblem] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const control = useRef<AbortController | null>(null);
  useEffect(() => () => control.current?.abort(), []);
  const busy = progress !== null;
  const all = useMemo(
    () => panelItems(doc, { missing, today: "" }).filter((i) => i.asset.kind === kind),
    [doc, missing, kind],
  );
  const shown = all.filter((i) => fits(i.asset, i.shelf, query)).reverse();

  const add = async (asset: Asset) => {
    const error = await placeInFilm(session, asset);
    if (error) setProblem(error);
    else onClose();
  };

  const onFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    const controller = new AbortController();
    control.current = controller;
    setProblem(null);
    setProgress(0);
    try {
      const result = await (kind === "image"
        ? importImage(chosen)
        : importMedia(chosen, {
            signal: controller.signal,
            onProgress: (done, total) => setProgress(done / total),
          }));
      if (controller.signal.aborted) return;
      if (!result.ok) return setProblem(result.message);
      // A film picked as sound is welcome: only what it is decides the layer.
      thumbFromFile(result.asset, chosen);
      await add({ ...result.asset, addedAt: new Date().toISOString() });
    } catch (error) {
      if (!controller.signal.aborted) setProblem(reportError(error, "import media").message);
    } finally {
      if (!controller.signal.aborted) setProgress(null);
    }
  };

  const tile = (item: Item, cell: { tabIndex: 0 | -1; "data-cell": number }) => {
    const { asset, bytes, uses, troubles } = item;
    return (
      <div className="as-item" data-lines={kind === "audio" || undefined}>
        <button
          type="button"
          className="asset-thumb"
          data-kind={kind}
          aria-label={`Add ${asset.name}`}
          disabled={busy}
          {...cell}
          onClick={() => void add(asset)}
        >
          <AssetPicture asset={asset} resolve={resolve} missing={troubles.has("missing")} />
        </button>
        <div className="asset-meta">
          <span className="as-words">
            <span title={asset.name}>{asset.name}</span>
            <small>
              {[
                troubles.has("missing") ? "Missing" : null,
                "storage" in asset && "duration" in asset.storage
                  ? lengthText(asset.storage.duration)
                  : null,
                sizeText(bytes),
                uses > 0 ? `${uses}×` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </span>
          {troubles.has("unused") ? (
            <IconButton
              icon={Trash2}
              label={`Remove ${asset.name}`}
              excludeFromTabOrder={cell.tabIndex === -1}
              onPress={() => {
                if (!removeAssets(session.editor, [asset.id]).length) setProblem("It is in use.");
              }}
            />
          ) : null}
        </div>
      </div>
    );
  };
  return (
    <Dialog title={WORDS[kind].title} isOpen wide onOpenChange={(open) => !open && onClose()}>
      {all.length > 0 ? (
        <FindField
          label={`Search ${WORDS[kind].title.toLowerCase()}`}
          value={query}
          onChange={setQuery}
        />
      ) : null}
      {shown.length ? (
        <div className="mp-list">
          <WindowGrid
            groups={[{ id: kind, items: shown, ...(kind === "audio" && { lines: true }) }]}
            sizes={SIZES}
            label={WORDS[kind].title}
            keyOf={(i) => i.asset.id}
          >
            {tile}
          </WindowGrid>
        </div>
      ) : (
        <p>{all.length ? "Nothing found" : "None yet"}</p>
      )}
      {busy ? (
        <div className="comp-progress">
          <progress aria-label="Import progress" value={progress} max={1} />
        </div>
      ) : null}
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="dialog-actions">
        <Button onPress={onClose}>Cancel</Button>
        <input
          ref={file}
          type="file"
          hidden
          aria-label={WORDS[kind].file}
          accept={(kind === "image" ? IMAGE_ACCEPT : MEDIA_ACCEPT).join(",")}
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Button variant="primary" isDisabled={busy} onPress={() => file.current?.click()}>
          Import
        </Button>
      </div>
    </Dialog>
  );
}
