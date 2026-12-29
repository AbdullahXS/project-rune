import type { Layer } from "@rune/document";
import { audioClips } from "@rune/motion";
import type { Peaks } from "@rune/render";
import { useEffect, useMemo, useRef, useState } from "react";
import { renderAssets } from "./assets.ts";
import { useComposition } from "./context.tsx";
import { type Engine, loadEngine } from "./engine.ts";
import type { Axis } from "./TrackRow.tsx";

/** One pair [lowest, highest] for each pixel from `from` on, as it will be heard. */
export function waveColumns(
  engine: Pick<Engine, "peakColumns">,
  peaks: Peaks,
  clips: ReturnType<typeof audioClips>,
  duration: number,
  from: number,
  pps: number,
  columns: number,
): Float32Array {
  const out = new Float32Array(columns * 2);
  for (let c = 0; c < columns; c++) {
    const t = from + c / pps;
    const clip = clips.find((k) => t >= k.start && t < k.end);
    if (!clip) continue;
    const place = clip.place ?? ((x: number) => clip.offset + (x - clip.start) * clip.speed);
    const [a, b] = [place(t), place(t + 1 / pps)];
    // Nothing is heard while it stands still.
    if (Math.abs(b - a) * pps < 0.02) continue;
    const raw = Math.min(a, b);
    const at = clip.loop ? raw % duration : raw;
    const [low = 0, high = 0] = engine.peakColumns(peaks, at, at + Math.abs(b - a), 1);
    const gain = clip.gain(t);
    out[c * 2] = low * gain;
    out[c * 2 + 1] = high * gain;
  }
  return out;
}

/** The sound of a layer, drawn over the part of its bar that is on screen. */
export function Waveform({ layer, axis }: { layer: Layer; axis: Axis }) {
  const { doc, comp } = useComposition();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [found, setFound] = useState<{ peaks: Peaks; loaded: number } | null>(null);
  const assetId = layer.type === "audio" || layer.type === "video" ? layer.props.assetId : "";
  const asset = doc.assets[assetId];
  const media = asset?.kind === "audio" || asset?.kind === "video" ? asset : null;
  const sha = media?.storage.sha256;
  const latest = useRef(doc);
  latest.current = doc;

  useEffect(() => {
    let gone = false;
    setFound(null);
    if (!sha) return;
    const show = (peaks: Peaks) => {
      if (!gone) setFound({ peaks, loaded: peaks.loaded });
    };
    void loadEngine()
      .then(async (loaded) => {
        if (gone) return;
        setEngine(loaded);
        const assets = renderAssets(() => latest.current);
        show(await loaded.peaks(latest.current, assetId, assets, show));
      })
      // The stage names files that are missing; the bar just stays plain.
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [sha, assetId]);

  // Along a curve a layer may be heard, fall silent and be heard again.
  const clips = useMemo(
    () => audioClips(doc, comp).filter((c) => c.id.split("#")[0] === layer.id),
    [doc, comp, layer.id],
  );
  const left = Math.max(layer.start, axis.left);
  const right = Math.min(layer.end, axis.left + axis.width / axis.pps);
  const width = Math.max(0, Math.ceil((right - left) * axis.pps));

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const height = el.clientHeight || 18;
    el.width = Math.max(1, Math.round(width * dpr));
    el.height = Math.max(1, Math.round(height * dpr));
    const g = el.getContext("2d");
    if (!g || !engine || !found || !clips.length || !media || width < 1) return;
    const { duration } = media.storage;
    const pps = axis.pps * dpr;
    const wave = waveColumns(engine, found.peaks, clips, duration, left, pps, el.width);
    g.fillStyle = getComputedStyle(el).color;
    const middle = el.height / 2;
    for (let x = 0; x < el.width; x++) {
      const top = Math.max(-1, Math.min(1, wave[x * 2 + 1] as number));
      const bottom = Math.max(-1, Math.min(1, wave[x * 2] as number));
      g.fillRect(x, middle * (1 - top), 1, Math.max(1, middle * (top - bottom)));
    }
  }, [engine, found, clips, media, left, width, axis.pps]);

  if (!media || width < 1) return null;
  return (
    <canvas
      ref={canvas}
      className="tl-wave"
      aria-hidden
      style={{ left: (left - layer.start) * axis.pps, width }}
    />
  );
}
