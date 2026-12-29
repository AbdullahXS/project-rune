import type { RuneDocument } from "@rune/document";
import { useEffect, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { storedMedia } from "../../features/assets/media-import.ts";
import { Line } from "../inspector/parts.tsx";

/** By the hash of the file, which says the same for as long as Rune is open. */
const known = new Map<string, Promise<string | null>>();

function hdrIn(doc: RuneDocument, assetId: string, sha: string) {
  let found = known.get(sha);
  if (!found) {
    found = (async () => {
      const file = await storedMedia(() => doc)(assetId);
      return file && (await import("@rune/render/media")).hdrOf(file);
    })();
    known.set(sha, found);
    // Asked again next time: the file may have arrived.
    found.then((kind) => kind === null && known.delete(sha)).catch(() => known.delete(sha));
  }
  return found;
}

/** Says that footage is HDR, and that it is shown at the brightness of everything else. */
export function HdrLine({ doc, assetId }: { doc: RuneDocument; assetId: string }) {
  const asset = doc.assets[assetId];
  const sha = asset?.kind === "video" ? asset.storage.sha256 : null;
  const [kind, setKind] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    setKind(null);
    if (!sha) return;
    hdrIn(doc, assetId, sha)
      .then((found) => !gone && setKind(found))
      .catch((error: unknown) => reportError(error, "footage colours"));
    return () => {
      gone = true;
    };
  }, [doc, assetId, sha]);
  if (!kind) return null;
  return (
    <Line label="Light">
      <span className="proxy-state">{`HDR (${kind}), at normal brightness`}</span>
    </Line>
  );
}
