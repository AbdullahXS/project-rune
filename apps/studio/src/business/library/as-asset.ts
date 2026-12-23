/** Bring a library file into this browser's store as a document asset. */
import { createId, type FontAsset, type ImageAsset } from "@rune/document";
import type { Endpoints, Resource } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { sha256Hex } from "../../platform/hash.ts";
import type { PlatformAdapter } from "../../platform/types.ts";

const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp", "image/avif", "image/gif"] as const;
const FONT_MIMES = ["font/woff2", "font/woff", "font/ttf", "font/otf"] as const;

/** Raster images and fonts can become assets directly; SVG goes through the editor's importer. */
export function isAssetKind(resource: Resource): boolean {
  if ((FONT_MIMES as readonly string[]).includes(resource.mime)) return true;
  return (
    (IMAGE_MIMES as readonly string[]).includes(resource.mime) &&
    Boolean(resource.width && resource.height)
  );
}

export type AssetResult =
  { ok: true; asset: ImageAsset | FontAsset } | { ok: false; message: string };

export async function resourceToAsset(
  resource: Resource,
  orgId: string,
  deps: {
    endpoints: Endpoints;
    platform: PlatformAdapter;
    /** Tells sync the organisation already holds this file. */
    knowFile: (tenant: string, sha256: string) => void;
  },
): Promise<AssetResult> {
  if (!isAssetKind(resource))
    return { ok: false, message: "Only images and fonts can be added from the library." };
  const res = await deps.endpoints.resources.download(orgId, resource.id);
  if (!res.ok) return { ok: false, message: errorMessage(res.error) };
  const bytes = new Uint8Array(await res.data.arrayBuffer());
  if ((await sha256Hex(bytes)) !== resource.sha256)
    return { ok: false, message: "The download didn't match the library's checksum. Try again." };
  await deps.platform.blobs.put(bytes, resource.mime);
  deps.knowFile(orgId, resource.sha256);

  const name = resource.name.replace(/\.[^.]+$/, "").slice(0, 120) || "Untitled";
  const storage = {
    key: `local/${resource.sha256}`,
    bytes: bytes.byteLength,
    sha256: resource.sha256,
  };
  const credit = {
    ...(resource.license && { license: resource.license }),
    ...(/^https:\/\/[^\s<>"']+$/.test(resource.source_url) && { sourceUrl: resource.source_url }),
  };
  const credited = Object.keys(credit).length > 0 ? { credit } : {};
  if ((FONT_MIMES as readonly string[]).includes(resource.mime)) {
    return {
      ok: true,
      asset: {
        id: createId("a"),
        kind: "font",
        name,
        storage: { ...storage, mime: resource.mime as FontAsset["storage"]["mime"] },
        ...credited,
      },
    };
  }
  return {
    ok: true,
    asset: {
      id: createId("a"),
      kind: "image",
      name,
      origin: "library",
      storage: {
        ...storage,
        mime: resource.mime as ImageAsset["storage"]["mime"],
        width: resource.width as number,
        height: resource.height as number,
      },
      ...credited,
    },
  };
}
