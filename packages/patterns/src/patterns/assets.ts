/** Collects the drawings and icons a set of sections needs, coloured by the project's tokens. */
import {
  createId,
  type IdFactory,
  type ImageAsset,
  type Operation,
  type VectorAsset,
  type VisualDNA,
} from "@rune/document";
import { iconAsset } from "@rune/graphics";
import { type Art, artAsset, type Ink } from "../art.ts";
import { type ColorName, createKit } from "../kit.ts";
import { pictureAsset } from "../picture-asset.ts";
import type { PictureKey } from "../pictures.ts";
import type { AssetSink } from "../types.ts";

export function createAssetSink(
  dna: VisualDNA,
  ids: IdFactory = createId,
): AssetSink & { operations(): Operation[] } {
  const kit = createKit(dna);
  const assets = new Map<string, VectorAsset>();
  /** Art is drawn with semantic inks; point each at a token this identity really has. */
  const resolve = (token: string) => {
    const name = token.slice("color.".length) as Ink;
    if (Object.hasOwn(dna.color, name)) return token;
    const role: ColorName = name === "pop" ? "accent" : name;
    return kit.color(role)?.token ?? kit.color("text")?.token ?? token;
  };
  const keep = (key: string, make: () => VectorAsset) => {
    let asset = assets.get(key);
    if (!asset) {
      asset = make();
      for (const node of Object.values(asset.nodes)) {
        for (const paint of ["fill", "stroke"] as const) {
          const value = (node as unknown as Record<string, unknown>)[paint];
          if (value && typeof value === "object" && "token" in value) {
            (value as { token: string }).token = resolve((value as { token: string }).token);
          }
        }
      }
      assets.set(key, asset);
    }
    return asset.id;
  };
  const pictures = new Map<PictureKey, ImageAsset>();
  const picture = (key: PictureKey) => {
    const asset = pictures.get(key) ?? pictureAsset(key, ids);
    pictures.set(key, asset);
    return asset.id;
  };
  return {
    picture,
    art: (art: Art) => keep(`art:${JSON.stringify(art)}`, () => artAsset(art, ids)),
    icon: (name, ink = "text") =>
      keep(`icon:${name}:${ink}`, () =>
        iconAsset(name, {
          ids,
          stroke: { token: kit.color(ink)?.token ?? "color.text" },
          strokeWidth: 1.75,
        }),
      ),
    operations: () =>
      [...assets.values(), ...pictures.values()].map((asset) => ({
        type: "asset.add",
        params: { asset },
      })),
  };
}
