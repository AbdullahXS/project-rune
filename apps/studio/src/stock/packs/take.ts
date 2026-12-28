/**
 * Brings an item of a pack into the project. The file is copied into the project's own assets, so
 * the project no longer needs the pack, here or on another computer.
 */
import { type Asset, createId } from "@rune/document";
import { importFont, importImage } from "../../features/assets/import.ts";
import { importMedia } from "../../features/assets/media-import.ts";
import { importSceneFile, type SceneAsset } from "../../features/assets/scene-import.ts";
import { checkPicture, checkSvg } from "../online/check.ts";
import { checkItem, isDrawing, PackError } from "./archive.ts";
import type { Found } from "./library.ts";
import { PACK_LICENCES, type PackItem } from "./manifest.ts";

export const creditOf = (item: PackItem) => ({
  author: item.author,
  sourceUrl: item.source,
  license: PACK_LICENCES[item.licence],
  retrieved: item.retrieved,
});

function unwrap<T extends Asset>(done: { ok: true; asset: T } | { ok: false; message: string }): T {
  if (!done.ok) throw new PackError(done.message);
  return done.asset;
}

/** The caller adds the asset. */
export async function assetOf({ pack, item }: Found): Promise<Asset> {
  const bytes = await pack.read(item.file);
  checkItem(item, bytes);
  const { name } = item;
  const more = { name, origin: "library" as const, credit: creditOf(item) };
  switch (item.kind) {
    case "picture":
    case "texture":
    case "illustration": {
      if (isDrawing(bytes)) {
        const { importSvg } = await import("../../editor/vector/import-svg.ts");
        const drawn = importSvg(checkSvg(bytes), { name });
        if (!drawn.ok) throw new PackError(drawn.reason);
        return { ...drawn.asset, id: createId("a"), name, credit: more.credit };
      }
      const file = new File([bytes], name, { type: checkPicture(bytes) });
      return { ...unwrap(await importImage(file)), ...more };
    }
    case "sound":
      return { ...unwrap(await importMedia(new File([bytes], name))), ...more };
    case "model":
    case "light": {
      const asset = unwrap<SceneAsset>(await importSceneFile(new File([bytes], name)));
      if ((asset.kind === "model") !== (item.kind === "model")) throw new PackError();
      return { ...asset, ...more };
    }
    case "font": {
      const asset = unwrap(await importFont(new File([bytes], name)));
      return { ...asset, name, credit: more.credit };
    }
  }
}
