import type { RuneDocument } from "@rune/document";
import { useEffect } from "react";
import { useView } from "../context.tsx";
import { Line } from "../inspector/parts.tsx";
import { dropProxies, findProxies, makeProxies, useProxies } from "./proxies.ts";

const size = (bytes: number) =>
  bytes < 1e6 ? `${Math.ceil(bytes / 1e3)} KB` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;

/** A stand-in for this footage, and for all other footage that is selected with it. */
export function ProxyLine({ doc, assetId }: { doc: RuneDocument; assetId: string }) {
  const states = useProxies((s) => s.of);
  const layers = useView((s) => s.layers);
  const compositionId = useView((s) => s.compositionId);
  useEffect(() => void findProxies(), []);
  const comp = doc.compositions?.[compositionId];
  const picked = layers.flatMap((id) => {
    const layer = comp?.layers[id];
    return layer?.type === "video" ? [layer.props.assetId] : [];
  });
  const shas = [...new Set([assetId, ...picked])].flatMap((id) => {
    const asset = doc.assets[id];
    return asset?.kind === "video" ? [asset.storage.sha256] : [];
  });
  const own = shas[0];
  if (!own) return null;
  const state = states.get(own);
  const text =
    state?.is === "making"
      ? `${Math.round(state.share * 100)}%`
      : state?.is === "waiting"
        ? "Waiting"
        : state?.is === "ready"
          ? size(state.bytes)
          : state?.why;
  const make = !state || state.is === "failed";
  return (
    <Line label="Proxy">
      {text ? (
        <span className="proxy-state" role="status">
          {text}
        </span>
      ) : null}
      <button
        type="button"
        className="btn"
        onClick={() => (make ? makeProxies(shas) : dropProxies(shas))}
      >
        {make ? "Make" : state.is === "ready" ? "Delete" : "Stop"}
      </button>
    </Line>
  );
}
