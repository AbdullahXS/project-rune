/** Bring a library file into this browser's store as a document asset. */
import { type Asset, createId, type FontAsset, type ImageAsset } from "@rune/document";
import type { Endpoints, Resource } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { extensionOf } from "../../assets/names.ts";
import { sha256Hex } from "../../platform/hash.ts";
import type { PlatformAdapter } from "../../platform/types.ts";

const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp", "image/avif", "image/gif"] as const;
const FONT_MIMES = ["font/woff2", "font/woff", "font/ttf", "font/otf"] as const;
/** The server gives no type of its own to a 3D model, a light or a colour look. */
const BY_NAME = /\.(glb|obj|hdr|exr|cube)$/i;

/** What a design can hold. PDFs and other papers stay in the library. */
export function isAssetKind(resource: Pick<Resource, "mime" | "name">): boolean {
  const { mime, name } = resource;
  return (
    ([...IMAGE_MIMES, ...FONT_MIMES, "image/svg+xml"] as string[]).includes(mime) ||
    /^(video|audio|model)\//.test(mime) ||
    BY_NAME.test(name)
  );
}

export type AssetResult =
  { ok: true; asset: Asset; note?: string } | { ok: false; message: string };

/** What the library knows about the file comes along with it. */
function aboutOf(resource: Resource): Pick<Asset, "credit" | "tags"> {
  const credit = {
    ...(resource.license && { license: resource.license }),
    ...(/^https:\/\/[^\s<>"']+$/.test(resource.source_url) && { sourceUrl: resource.source_url }),
  };
  const tags = [...new Set(resource.tags.map((t) => t.slice(0, 40)))].slice(0, 50);
  return {
    ...(Object.keys(credit).length > 0 && { credit }),
    ...(tags.length > 0 && { tags }),
  };
}

export async function resourceToAsset(
  resource: Resource,
  orgId: string,
  deps: {
    endpoints: Endpoints;
    platform: PlatformAdapter;
    /** Tells sync the organisation already holds this file. */
    knowFile: (tenant: string, sha256: string) => void;
    /** Opens what has to be read first: drawings, films, sounds, models, light, looks. */
    read?: (file: File) => Promise<AssetResult>;
  },
): Promise<AssetResult> {
  if (!isAssetKind(resource))
    return { ok: false, message: "This kind of file stays in the library." };
  const res = await deps.endpoints.resources.download(orgId, resource.id);
  if (!res.ok) return { ok: false, message: errorMessage(res.error) };
  const bytes = new Uint8Array(await res.data.arrayBuffer());
  if ((await sha256Hex(bytes)) !== resource.sha256)
    return { ok: false, message: "The download didn't match the library's checksum. Try again." };

  const name = resource.name.replace(/\.[^.]+$/, "").slice(0, 120) || "Untitled";
  const about = aboutOf(resource);
  const isFont = (FONT_MIMES as readonly string[]).includes(resource.mime);
  const isImage = (IMAGE_MIMES as readonly string[]).includes(resource.mime);
  if (!isFont && !(isImage && resource.width && resource.height)) {
    const read = deps.read ?? (await import("../../editor/assets/asset-commands.ts")).readFile;
    // The endings tell the readers what it is.
    const ending = extensionOf(resource.mime) || (resource.mime === "image/svg+xml" ? ".svg" : "");
    const fileName = /\.[a-z0-9]{2,5}$/i.test(resource.name) ? resource.name : name + ending;
    const result = await read(new File([bytes], fileName, { type: resource.mime }));
    if (!result.ok) return result;
    if ("storage" in result.asset && result.asset.storage.sha256 === resource.sha256) {
      deps.knowFile(orgId, resource.sha256);
    }
    return { ...result, asset: { ...result.asset, name, ...about } as Asset };
  }

  await deps.platform.blobs.put(bytes, resource.mime);
  deps.knowFile(orgId, resource.sha256);
  const storage = {
    key: `local/${resource.sha256}`,
    bytes: bytes.byteLength,
    sha256: resource.sha256,
  };
  if (isFont) {
    return {
      ok: true,
      asset: {
        id: createId("a"),
        kind: "font",
        name,
        storage: { ...storage, mime: resource.mime as FontAsset["storage"]["mime"] },
        ...about,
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
      ...about,
    },
  };
}
