/** The small picture of an asset, whatever its kind. */
import type { Asset } from "@rune/document";
import { CloudOff } from "lucide-react";
import { useMemo } from "react";
import { svgUrl } from "../create/svg.ts";
import { KIND_NAMES, SHELF_ICONS, shelfOf } from "./kinds.ts";
import { useThumb } from "./thumbs.ts";
import "./assets.css";

export type Resolve = (path: string) => string | undefined;

export function AssetPicture({
  asset,
  resolve,
  missing,
  ask,
}: {
  asset: Asset;
  /** Colours of the design a drawing belongs to. */
  resolve: Resolve;
  missing?: boolean;
  /** Draw it also when the file is large. */
  ask?: boolean;
}) {
  const { url, as, state } = useThumb(asset, !missing, ask);
  const drawn = useMemo(
    () => (asset.kind === "vector" ? svgUrl(asset, resolve) : null),
    [asset, resolve],
  );
  const Icon = missing || state === "missing" ? CloudOff : SHELF_ICONS[shelfOf(asset.kind)];
  const src = drawn ?? url;
  if (src && (drawn || as === "picture")) {
    return <img className="ap-img" src={src} alt="" draggable={false} decoding="async" />;
  }
  if (src && as === "ink") {
    return (
      <span
        className="ap-ink"
        aria-hidden
        style={{ maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")` }}
      />
    );
  }
  return (
    <span className="ap-none" data-waiting={state === "waiting" && !missing ? "" : undefined}>
      <Icon size={22} strokeWidth={1.25} aria-hidden />
      {missing ? (
        <span className="sr-only">{`The ${KIND_NAMES[asset.kind]} is missing`}</span>
      ) : null}
    </span>
  );
}
