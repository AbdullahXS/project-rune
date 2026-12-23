/** Turns a composition's clips into samples, opening each file as it is first heard. */
import type { RuneDocument } from "@rune/document";
import type { AudioClip } from "@rune/motion";
import type { RenderAssets } from "../types.ts";
import { mixSegment, type Stereo, segments, sourceRange, stereo } from "./mix.ts";
import { PcmReader } from "./reader.ts";

export class Mixer {
  /** Names of files that are not on this device or cannot be decoded; they are silent. */
  readonly missing = new Set<string>();
  /** One reader for each clip, so two clips of one file do not fight over its decoder. */
  private readonly readers = new Map<string, Promise<PcmReader | null>>();
  private readonly host: RenderAssets;

  constructor(host: RenderAssets) {
    this.host = host;
  }

  private reader(doc: RuneDocument, clip: AudioClip): Promise<PcmReader | null> {
    const asset = doc.assets[clip.assetId];
    const sha = asset?.kind === "video" || asset?.kind === "audio" ? asset.storage.sha256 : "";
    const key = `${clip.id}:${sha}`;
    let reader = this.readers.get(key);
    if (!reader) {
      const name = asset?.name ?? clip.assetId;
      reader = (async () => {
        const file = await this.host.media?.(clip.assetId);
        if (!file) throw new Error("missing");
        return PcmReader.open(file);
      })().then(
        (opened) => {
          this.missing.delete(name);
          return opened;
        },
        () => {
          this.missing.add(name);
          return null;
        },
      );
      this.readers.set(key, reader);
    }
    return reader;
  }

  /** Opens every file the clips need. */
  async prepare(doc: RuneDocument, clips: readonly AudioClip[]): Promise<void> {
    await Promise.all(clips.map((clip) => this.reader(doc, clip)));
  }

  /** The sum of the clips over output samples [from, from + frames), not yet limited. */
  async mix(
    doc: RuneDocument,
    clips: readonly AudioClip[],
    from: number,
    frames: number,
    rate: number,
  ): Promise<Stereo> {
    const out = stereo(frames);
    // One after another: each adds into the same buffer and the order must not vary.
    for (const clip of clips) {
      const asset = doc.assets[clip.assetId];
      if (asset?.kind !== "video" && asset?.kind !== "audio") continue;
      const parts = segments(clip, asset.storage.duration, from, from + frames, rate);
      if (!parts.length) continue;
      const reader = await this.reader(doc, clip);
      if (!reader) continue;
      for (const part of parts) {
        const range = sourceRange(clip, part, rate, reader.rate);
        const pcm = await reader.read(range.from, range.to);
        mixSegment(out, from, rate, clip, asset.storage.duration, part, pcm);
      }
    }
    return out;
  }

  /** Forgets what failed, so a file that has arrived is opened. Open files stay open. */
  retry(): void {
    this.missing.clear();
    for (const [key, reader] of this.readers) {
      void reader.then((r) => {
        if (!r && this.readers.get(key) === reader) this.readers.delete(key);
      });
    }
  }

  dispose(): void {
    for (const reader of this.readers.values()) void reader.then((r) => r?.dispose());
    this.readers.clear();
    this.missing.clear();
  }
}
