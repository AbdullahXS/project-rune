/** Chooses the photo to work on: one of the project's, or a file of this device. */
import type { ImageAsset } from "@rune/document";
import { ImagePlus } from "lucide-react";
import { type DragEvent, useState } from "react";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { reportError } from "../engine/errors.ts";
import { useAssetUrls } from "../features/assets/asset-urls.ts";
import { IMAGE_ACCEPT, importImage } from "../features/assets/import.ts";
import { getPlatform } from "../platform/index.ts";
import { Button, Dialog } from "../ui/primitives.tsx";
import { openPhoto } from "./photo.ts";
import { placePhoto } from "./place-photo.ts";

export function PictureChooser({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const assets = useEditor((s) => s.doc.assets);
  const urls = useAssetUrls(assets);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pictures = Object.values(assets).filter((a): a is ImageAsset => a.kind === "image");

  const place = (asset: ImageAsset) => {
    const refused = placePhoto(store, asset);
    if (refused) return setProblem(refused);
    onClose();
    openPhoto(store, asset.id);
  };
  /** Type, size and dimensions are checked by the importer before anything is decoded. */
  const take = async (file: File | null | undefined) => {
    if (!file) return;
    setBusy(true);
    setProblem(null);
    const result = await importImage(file, { whole: true }).catch((error: unknown) => ({
      ok: false as const,
      message: reportError(error, "import picture").message,
    }));
    setBusy(false);
    if (result.ok) place(result.asset);
    else setProblem(result.message);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    void take(e.dataTransfer.files[0]);
  };

  return (
    <Dialog title="Choose a photo" isOpen onOpenChange={(o) => !o && onClose()} wide>
      <button
        type="button"
        className="ws-drop"
        disabled={busy}
        onDragOver={(e) => e.preventDefault()}
        onDrop={drop}
        onClick={() => void getPlatform().files.open(IMAGE_ACCEPT).then(take)}
      >
        <ImagePlus size={24} strokeWidth={1.5} aria-hidden />
        {busy ? "Importing…" : "Choose a file or drop it here"}
      </button>
      {pictures.length ? (
        <ul className="ws-pictures" aria-label="Photos in this project">
          {pictures.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => place(a)}>
                <img src={urls.get(a.id)} alt="" />
                <span>{a.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="dialog-actions">
        <Button onPress={onClose}>Not now</Button>
      </div>
    </Dialog>
  );
}
