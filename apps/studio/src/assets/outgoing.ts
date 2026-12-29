/** An asset as a file for somebody else: a library, a folder, another program. */
import type { Asset } from "@rune/document";
import type { Outgoing } from "../business/library/SaveToLibrary.tsx";
import { svgText } from "../create/svg.ts";
import { getPlatform } from "../platform/index.ts";
import { extensionOf, fileName } from "./names.ts";

export function outgoing(
  asset: Asset,
  resolve: (path: string) => string | undefined,
  whole: () => Promise<Asset | undefined> = async () => asset,
): Outgoing {
  const { name, tags = [], credit } = asset;
  return {
    name,
    tags,
    ...(credit?.license && { license: credit.license }),
    ...(credit?.sourceUrl && { sourceUrl: credit.sourceUrl }),
    async file() {
      const now = (await whole()) ?? asset;
      if (now.kind === "vector") {
        return new File([svgText(now, resolve)], `${fileName(name)}.svg`, {
          type: "image/svg+xml",
        });
      }
      const { sha256, mime } = now.storage;
      const blob = await getPlatform().blobs.getFile(sha256);
      if (!blob) return null;
      return new File([blob], `${fileName(name)}${extensionOf(mime)}`, { type: mime });
    },
  };
}
