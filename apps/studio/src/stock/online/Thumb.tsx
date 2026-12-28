/** A preview fetched with the same checks as a download, and shown from a blob: address. */
import { useEffect, useState } from "react";
import type { Previews } from "./previews.ts";
import type { Result } from "./types.ts";

export function Thumb({ result, previews }: { result: Result; previews: Previews | null }) {
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    let url: string | null = null;
    let face: FontFace | null = null;
    if (!previews) return;
    void (async () => {
      const blob = await previews(result);
      if (gone) return;
      if (result.kind === "font") {
        const family = `rune-online-${result.id}`;
        face = await new FontFace(family, await blob.arrayBuffer()).load();
        if (gone) return;
        document.fonts.add(face);
        setShown(family);
        return;
      }
      url = URL.createObjectURL(blob);
      setShown(url);
    })().catch(() => {});
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
      if (face) document.fonts.delete(face);
      setShown(null);
    };
  }, [result, previews]);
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
