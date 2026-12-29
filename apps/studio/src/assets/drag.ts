/** What is carried when assets are dragged onto a page, a timeline or into a scene. */
import { type Asset, AssetSchema } from "@rune/document";
import { z } from "zod";

/** Only its presence can be read while the pointer is still moving; see `carriesAssets`. */
export const ASSET_DRAG = "application/x-rune-assets";

const CarriedSchema = z.strictObject({
  /** The project they are part of. None: from My assets, to be added where they land. */
  docId: z.string().max(100).optional(),
  assets: z.array(AssetSchema).min(1).max(100),
});
/** Whole records: their files are on this device, addressed by hash. */
export interface CarriedAssets {
  docId?: string | undefined;
  assets: Asset[];
}

export function carryAssets(data: DataTransfer, carried: CarriedAssets): void {
  data.effectAllowed = "copy";
  data.setData(ASSET_DRAG, JSON.stringify(carried));
}

/** For `dragover`, where the contents cannot be read yet. */
export const carriesAssets = (data: DataTransfer | null): boolean =>
  data?.types.includes(ASSET_DRAG) ?? false;

/** On `drop`. Another window may have sent it, so it is checked again. */
export function readCarried(data: DataTransfer | null): CarriedAssets | null {
  const text = data?.getData(ASSET_DRAG);
  if (!text) return null;
  try {
    const parsed = CarriedSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
