/** A preview fetched with the same checks as a download, and shown from a blob: address. */
import { useEffect, useState } from "react";
import { checkPicture, checkSvg } from "./check.ts";
import { fontFile } from "./fontsource.ts";
import { getBytes, LIMITS } from "./net.ts";
import type { Result } from "./types.ts";

const AT_ONCE = 4;
let busy = 0;
const waiting: (() => void)[] = [];

/** Previews queue, so that a source is not asked for dozens of files at the same moment. */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  while (busy >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  busy++;
  try {
    return await work();
  } finally {
    busy--;
    waiting.shift()?.();
  }
}

export async function previewBlob(result: Result, signal: AbortSignal): Promise<Blob> {
  const { source, preview } = result;
  if (result.kind === "font") {
    const address = await fontFile(result.id, { signal });
    return new Blob([await getBytes(source, address, LIMITS.font, { signal })]);
  }
  if (!preview) throw new Error("No preview");
  const bytes = await getBytes(source, preview, LIMITS.preview, { signal });
  if (result.kind === "icon") return new Blob([checkSvg(bytes)], { type: "image/svg+xml" });
  return new Blob([bytes], { type: checkPicture(bytes) });
}

export function Thumb({ result }: { result: Result }) {
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    let url: string | null = null;
    let face: FontFace | null = null;
    void inTurn(async () => {
      stop.signal.throwIfAborted();
      const blob = await previewBlob(result, stop.signal);
      if (result.kind === "font") {
        const family = `rune-online-${result.id}`;
        face = await new FontFace(family, await blob.arrayBuffer()).load();
        if (stop.signal.aborted) return;
        document.fonts.add(face);
        setShown(family);
        return;
      }
      url = URL.createObjectURL(blob);
      if (!stop.signal.aborted) setShown(url);
      else URL.revokeObjectURL(url);
    }).catch(() => {});
    return () => {
      stop.abort();
      if (url) URL.revokeObjectURL(url);
      if (face) document.fonts.delete(face);
      setShown(null);
    };
  }, [result]);

  if (!shown) return <span className="online-thumb" aria-hidden />;
  if (result.kind === "font") {
    return (
      <span className="online-thumb online-type" style={{ fontFamily: `"${shown}"` }} aria-hidden>
        Ag
      </span>
    );
  }
  if (result.mono) {
    return (
      <span className="online-thumb" aria-hidden>
        <span className="online-ink" style={{ maskImage: `url("${shown}")` }} />
      </span>
    );
  }
  return (
    <span className="online-thumb">
      <img src={shown} alt="" />
    </span>
  );
}
