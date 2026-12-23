import { createLayer, type Layer, type MediaAsset } from "@rune/document";
import { snapToFrame } from "@rune/motion";
import { useEffect, useRef, useState } from "react";
import { reportError } from "../engine/errors.ts";
import { importMedia, MEDIA_ACCEPT } from "../features/assets/media-import.ts";
import { Button, Dialog } from "../ui/primitives.tsx";
import { useEditor, useSession } from "./context.tsx";
import { nextName } from "./edits.ts";
import type { Session } from "./session.ts";
import { timecode } from "./timeline-math.ts";

type Playable = Extract<MediaAsset, { kind: "video" | "audio" }>;

/** A layer from the playhead on, as long as the file. Adds the file too when it is new. */
export function addMediaLayer(session: Session, asset: Playable, isNew = false): string | null {
  const comp = session.comp();
  const view = session.view.getState();
  const start = snapToFrame(Math.min(view.time, comp.duration - 1 / comp.fps), comp.fps);
  // At least a frame, and never past the last whole frame of the file.
  const length = Math.max(1, Math.floor(asset.storage.duration * comp.fps + 1e-3)) / comp.fps;
  const span = { start, end: snapToFrame(start + length, comp.fps) };
  const name = nextName(comp, asset.name.slice(0, 120));
  let layer: Layer;
  if (asset.kind === "video") {
    const { width, height } = asset.storage;
    const k = Math.min(1, comp.width / width, comp.height / height);
    layer = createLayer(comp, "video", {
      ...span,
      name,
      props: { assetId: asset.id } as never,
      transform: { scale: { v: [k, k] } },
    }) as Layer;
  } else {
    layer = createLayer(comp, "audio", {
      ...span,
      name,
      props: { assetId: asset.id } as never,
    }) as Layer;
  }
  const above = view.layers.at(-1);
  // Sound has no place in the picture: it goes below everything.
  const index =
    asset.kind === "audio"
      ? 0
      : above
        ? comp.layerOrder.indexOf(above) + 1
        : comp.layerOrder.length;
  const error = session.run(
    [
      ...(isNew ? [{ type: "asset.add", params: { asset } }] : []),
      { type: "layer.add", params: { compositionId: comp.id, layers: [layer], index } },
    ],
    `Add ${layer.name}`,
  );
  if (!error) view.selectLayers([layer.id]);
  return error;
}

export function MediaPicker({ kind, onClose }: { kind: "video" | "audio"; onClose: () => void }) {
  const session = useSession();
  const assets = useEditor((s) => s.doc.assets);
  const [problem, setProblem] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const control = useRef<AbortController | null>(null);
  useEffect(() => () => control.current?.abort(), []);
  const busy = progress !== null;
  const known = Object.values(assets).filter((a): a is Playable => a.kind === kind);

  const add = (asset: Playable, isNew = false) => {
    const error = addMediaLayer(session, asset, isNew);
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
      const result = await importMedia(chosen, {
        signal: controller.signal,
        onProgress: (done, total) => setProgress(done / total),
      });
      if (controller.signal.aborted) return;
      if (!result.ok) return setProblem(result.message);
      // A film picked as sound is welcome: only what it is decides the layer.
      add(result.asset as Playable, true);
    } catch (error) {
      if (!controller.signal.aborted) setProblem(reportError(error, "import media").message);
    } finally {
      if (!controller.signal.aborted) setProgress(null);
    }
  };

  return (
    <Dialog
      title={kind === "video" ? "Footage" : "Sound"}
      isOpen
      onOpenChange={(open) => !open && onClose()}
    >
      {known.length ? (
        <ul className="page-list">
          {known.map((asset) => (
            <li key={asset.id}>
              <button
                type="button"
                className="list-item"
                disabled={busy}
                onClick={() => add(asset)}
              >
                <span>{asset.name}</span>
                <span className="comp-length">{timecode(asset.storage.duration, 30)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>None yet</p>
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
          aria-label={kind === "video" ? "Footage file" : "Sound file"}
          accept={MEDIA_ACCEPT.join(",")}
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
