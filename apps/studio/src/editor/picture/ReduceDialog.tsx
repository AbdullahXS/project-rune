/** A smaller file for a picture, with its result visible before it is kept. */
import type { ImageAsset, Operation, PictureAdjust } from "@rune/document";
import { useEffect, useState } from "react";
import { Button, Dialog, Segmented } from "../../ui/primitives.tsx";
import { useEditorStore } from "../store-context.tsx";
import { Amount } from "../vector/Amount.tsx";
import { develop, keep, maskOf } from "./develop.ts";

const weight = (bytes: number) =>
  bytes >= 1e6 ? `${(bytes / 1e6).toFixed(2)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;

export function ReduceDialog({
  source,
  adjust,
  shown,
  width,
  onClose,
}: {
  source: ImageAsset;
  adjust: PictureAdjust;
  shown: ImageAsset;
  /** Width on the page, for a side length that is still sharp on dense screens. */
  width: number | null;
  onClose: () => void;
}) {
  const store = useEditorStore();
  const longest = Math.max(source.storage.width, source.storage.height);
  const fitting = Math.min(
    longest,
    Math.max(64, Math.ceil(((width ?? longest / 2) * 2 * longest) / source.storage.width)),
  );
  const [max, setMax] = useState(fitting);
  const [quality, setQuality] = useState(80);
  const [made, setMade] = useState<Awaited<ReturnType<typeof develop>> & { url: string }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    let url = "";
    const timer = setTimeout(() => {
      develop(source.storage, {}, { max, quality: quality / 100, mime: "image/webp" }).then(
        (next) => {
          if (stopped) return;
          url = URL.createObjectURL(next.blob);
          setMade({ ...next, url });
        },
        () => !stopped && setProblem("This picture could not be read."),
      );
    }, 180);
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (url) setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
  }, [source, max, quality]);

  const apply = async () => {
    if (!made) return;
    setBusy(true);
    try {
      const start = store.getState().doc.assets;
      const storage = await keep(made);
      const smaller = { ...source, storage };
      const ops: Operation[] = [{ type: "asset.replace", params: { asset: smaller } }];
      if (shown.id !== source.id) {
        const again = await keep(
          await develop(storage, adjust, { quality: quality / 100, mask: maskOf(start, adjust) }),
        );
        ops.push({ type: "asset.replace", params: { asset: { ...shown, storage: again } } });
      }
      const { doc, dispatch } = store.getState();
      if (doc.assets[shown.id] !== start[shown.id]) return onClose();
      const r = dispatch(ops, { label: "Reduce file size" });
      if (r.ok) onClose();
      else setProblem(r.error.message);
    } catch {
      setProblem("The smaller picture could not be kept.");
    } finally {
      setBusy(false);
    }
  };

  const before = source.storage.bytes;
  const less = made ? Math.round((1 - made.blob.size / before) * 100) : 0;
  return (
    <Dialog title="Reduce file size" isOpen onOpenChange={(open) => !open && onClose()}>
      <div className="picture-reduce">
        <div className="picture-reduce-view">{made ? <img src={made.url} alt="" /> : null}</div>
        <Segmented
          label="Longest side"
          value={max === longest ? "full" : max === fitting ? "sharp" : "custom"}
          options={[
            { id: "full", label: "Full size" },
            { id: "sharp", label: "As shown", title: "Twice the size on the page" },
            { id: "custom", label: "Custom" },
          ]}
          onChange={(id) =>
            setMax(
              id === "full"
                ? longest
                : id === "sharp"
                  ? fitting
                  : Math.max(64, Math.round(longest / 2) - 1),
            )
          }
        />
        <Amount
          label="Longest side"
          value={max}
          min={Math.min(64, longest)}
          max={longest}
          unit="px"
          onChange={setMax}
        />
        <Amount label="Quality" value={quality} min={20} max={100} unit="%" onChange={setQuality} />
        <p className="picture-weights" role="status">
          <span>{weight(before)}</span>
          <strong>{made ? weight(made.blob.size) : "…"}</strong>
          {made ? <span>{less > 0 ? `${less}% smaller` : "Not smaller"}</span> : null}
        </p>
        {problem ? (
          <p className="field-error" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="picture-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button
            variant="primary"
            isDisabled={busy || !made || less <= 0}
            onPress={() => void apply()}
          >
            Reduce
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
