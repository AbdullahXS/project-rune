/** Pictures that come with Rune, as assets with their author, licence and source. */
import type { IdFactory, ImageAsset } from "@rune/document";
import { PICTURES, type PictureKey } from "./pictures.ts";

export type { PictureKey } from "./pictures.ts";
/** `from.library` of these assets; the app stores their files by this name. */
export const PICTURE_LIBRARY = "rune-pictures";

export function pictureAsset(key: PictureKey, ids: IdFactory): ImageAsset {
  const { name, width, height, bytes, sha256, ...credit } = PICTURES[key];
  return {
    id: ids("a"),
    kind: "image",
    name,
    storage: { key: `local/${sha256}`, mime: "image/webp", bytes, width, height, sha256 },
    origin: "library",
    from: { library: PICTURE_LIBRARY, id: key },
    credit: { ...credit },
  };
}
