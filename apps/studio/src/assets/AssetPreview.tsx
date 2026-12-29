/** An asset seen large, or heard. */
import type { Asset } from "@rune/document";
import { type ReactNode, useEffect, useState } from "react";
import { getPlatform } from "../platform/index.ts";
import { AssetPicture, type Resolve } from "./AssetPicture.tsx";

/** The file itself, read only while it is shown. */
export function useFileUrl(sha256: string | null): string | null | "missing" {
  const [url, setUrl] = useState<string | null | "missing">(null);
  useEffect(() => {
    setUrl(null);
    if (!sha256) return;
    let live = true;
    let made: string | null = null;
    void getPlatform()
      .blobs.getFile(sha256)
      .then((blob) => {
        if (!live) return;
        made = blob ? URL.createObjectURL(blob) : null;
        setUrl(made ?? "missing");
      });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [sha256]);
  return url;
}

const DIRECT = new Set<Asset["kind"]>(["image", "video", "audio", "font"]);

function Specimen({ url, name, other }: { url: string; name: string; other: ReactNode }) {
  const [family, setFamily] = useState<string | null | "refused">(null);
  useEffect(() => {
    const own = `rune-look-${Math.random().toString(36).slice(2)}`;
    let face: FontFace | null = null;
    let live = true;
    const load = async () => {
      face = new FontFace(own, await (await fetch(url)).arrayBuffer());
      await face.load();
      if (!live) return;
      document.fonts.add(face);
      setFamily(own);
    };
    load().catch(() => live && setFamily("refused"));
    return () => {
      live = false;
      if (face) document.fonts.delete(face);
    };
  }, [url]);
  if (family === "refused") return other;
  return (
    <div className="pv-font" style={family ? { fontFamily: `"${family}"` } : { opacity: 0 }}>
      <p>{name}</p>
      <p>ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789</p>
      <p>The quick brown fox jumps over the lazy dog</p>
    </div>
  );
}

export function AssetPreview({ asset, resolve }: { asset: Asset; resolve: Resolve }) {
  const direct = DIRECT.has(asset.kind) && asset.kind !== "vector";
  const url = useFileUrl(direct && "storage" in asset ? asset.storage.sha256 : null);
  const media = url && url !== "missing" ? url : null;
  return (
    <div className="pv" data-kind={asset.kind}>
      {asset.kind === "video" && media ? (
        // biome-ignore lint/a11y/useMediaCaption: a file of one's own, as it is
        <video src={media} controls playsInline />
      ) : asset.kind === "audio" ? (
        <>
          <AssetPicture asset={asset} resolve={resolve} missing={url === "missing"} ask />
          {/* biome-ignore lint/a11y/useMediaCaption: as above */}
          {media ? <audio src={media} controls /> : null}
        </>
      ) : asset.kind === "image" && media ? (
        <img src={media} alt={asset.name} />
      ) : asset.kind === "font" && media ? (
        <Specimen
          url={media}
          name={asset.name}
          other={<AssetPicture asset={asset} resolve={resolve} ask />}
        />
      ) : (
        <AssetPicture asset={asset} resolve={resolve} missing={url === "missing"} ask />
      )}
    </div>
  );
}
