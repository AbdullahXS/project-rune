/** Saves the developed photo as a file of its own. */
import type { OutputSpace, Settings } from "@rune/raw";
import { useRef, useState } from "react";
import { Amount } from "../editor/vector/Amount.tsx";
import { getPlatform } from "../platform/index.ts";
import { canWrite } from "../platform/web-canvas.ts";
import { Button, Dialog, Segmented } from "../ui/primitives.tsx";
import type { SaveFormat } from "./protocol.ts";
import type { RawSession } from "./session.ts";

const ENDS: Record<SaveFormat, string> = { jpeg: "jpg", png: "png", webp: "webp", tiff: "tif" };
type Size = "full" | "2048" | "1200";

export function SaveDialog({
  session,
  settings,
  name,
  onClose,
}: {
  session: RawSession;
  settings: Settings;
  name: string;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<SaveFormat>("jpeg");
  const [space, setSpace] = useState<OutputSpace>("srgb");
  const [size, setSize] = useState<Size>("full");
  const [quality, setQuality] = useState(92);
  const [share, setShare] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  const close = () => {
    stop.current?.abort();
    onClose();
  };
  const save = async () => {
    const control = new AbortController();
    stop.current = control;
    setError(null);
    setShare(0);
    try {
      const { blob } = await session.save(settings, {
        format,
        space,
        size: size === "full" ? "full" : Number(size),
        quality: quality / 100,
        signal: control.signal,
        onProgress: setShare,
      });
      if (control.signal.aborted) return;
      const file = `${name.replace(/[^\p{L}\p{N}\-_ .()]+/gu, "").trim() || "photo"}.${ENDS[format]}`;
      await getPlatform().files.save(blob, file);
      onClose();
    } catch (e) {
      if (!control.signal.aborted) {
        setError(e instanceof Error ? e.message : "The photo could not be saved.");
      }
    } finally {
      setShare(null);
    }
  };
  return (
    <Dialog title="Save photo as a file" isOpen onOpenChange={(open) => !open && close()}>
      <div className="rw-form">
        <Segmented
          label="Format"
          value={format}
          onChange={setFormat}
          options={[
            { id: "jpeg", label: "JPEG" },
            ...(canWrite("image/webp") ? [{ id: "webp" as const, label: "WebP" }] : []),
            { id: "png", label: "PNG" },
            { id: "tiff", label: "TIFF", title: "16 bits a colour, for work in other programs" },
          ]}
        />
        <Segmented
          label="Longest side"
          value={size}
          onChange={setSize}
          options={[
            { id: "full", label: "Full size" },
            { id: "2048", label: "2048 px" },
            { id: "1200", label: "1200 px" },
          ]}
        />
        <Segmented
          label="Colours"
          value={space}
          onChange={setSpace}
          options={[
            { id: "srgb", label: "sRGB", title: "Looks the same everywhere" },
            { id: "display-p3", label: "Display P3", title: "Stronger colours on wide screens" },
          ]}
        />
        {format === "jpeg" || format === "webp" ? (
          <Amount label="Quality" value={quality} min={40} max={100} onChange={setQuality} />
        ) : null}
        {share !== null ? (
          <progress value={share} max={1} aria-label="Saving" className="rw-progress" />
        ) : null}
        {error ? <p role="alert">{error}</p> : null}
        <div className="rw-form-end">
          <Button onPress={close}>Cancel</Button>
          <Button variant="primary" isDisabled={share !== null} onPress={() => void save()}>
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
