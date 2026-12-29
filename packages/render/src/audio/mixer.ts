/** Turns a composition's clips into samples, opening each file as it is first heard. */
import type { RuneDocument } from "@rune/document";
import type { AudioClip } from "@rune/motion";
import type { RenderAssets } from "../types.ts";
import { Chain, hasFx } from "./fx/chain.ts";
import { FRAME, NoiseProfile } from "./fx/denoise.ts";
import { bare, mixReady, mixSegment, type Stereo, segments, sourceRange, stereo } from "./mix.ts";
import { PcmReader } from "./reader.ts";
import { isWarped, Warper } from "./warp.ts";

/** Seconds of each part listened to for noise, and how many there are at most. */
const LISTEN = 1.5;
const PARTS = 32;

export class Mixer {
  /** Names of files that are not on this device or cannot be decoded; they are silent. */
  readonly missing = new Set<string>();
  /** One reader for each clip, so two clips of one file do not fight over its decoder. */
  private readonly readers = new Map<string, Promise<PcmReader | null>>();
  private readonly chains = new Map<string, { key: string; chain: Chain }>();
  /** Steady noise of a file at a speed and rate. */
  private readonly noises = new Map<string, Promise<Float64Array | null>>();
  private readonly warpers = new Map<string, Warper>();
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
      if (hasFx(clip.sound)) {
        const first = Math.max(from, Math.ceil(clip.start * rate - 1e-6));
        const last = Math.min(from + frames, Math.ceil(clip.end * rate - 1e-6));
        const { duration, sha256 } = asset.storage;
        const chain = await this.chain(clip, duration, sha256, reader, rate);
        const dry = (a: number, b: number) => this.dry(clip, duration, reader, rate, a, b);
        mixReady(out, from, rate, clip, await chain.render(dry, first, last), first);
        continue;
      }
      if (isWarped(clip)) {
        const first = Math.max(from, Math.ceil(clip.start * rate - 1e-6));
        const last = Math.min(from + frames, Math.ceil(clip.end * rate - 1e-6));
        const { duration } = asset.storage;
        const ready = await this.warper(clip).render(clip, duration, reader, rate, first, last);
        mixReady(out, from, rate, clip, ready, first);
        continue;
      }
      for (const part of parts) {
        const range = sourceRange(clip, part, rate, reader.rate);
        const pcm = await reader.read(range.from, range.to);
        mixSegment(out, from, rate, clip, asset.storage.duration, part, pcm);
      }
    }
    return out;
  }

  private warper({ id }: AudioClip): Warper {
    let warper = this.warpers.get(id);
    if (!warper) {
      warper = new Warper();
      this.warpers.set(id, warper);
    }
    return warper;
  }

  private async dry(
    clip: AudioClip,
    duration: number,
    reader: PcmReader,
    rate: number,
    from: number,
    to: number,
  ): Promise<Stereo> {
    const whole = bare(clip, duration);
    if (isWarped(whole)) return this.warper(clip).render(whole, duration, reader, rate, from, to);
    const out = stereo(to - from);
    for (const part of segments(whole, duration, from, to, rate)) {
      const range = sourceRange(whole, part, rate, reader.rate);
      const pcm = await reader.read(range.from, range.to);
      mixSegment(out, from, rate, whole, duration, part, pcm);
    }
    return out;
  }

  private async chain(
    clip: AudioClip,
    duration: number,
    sha: string,
    reader: PcmReader,
    rate: number,
  ): Promise<Chain> {
    const { sound = {}, start, offset, place, keepPitch } = clip;
    const speed = isWarped(clip) ? 1 : clip.speed;
    const way = place
      ? Array.from({ length: 33 }, (_, i) => place(start + ((clip.end - start) * i) / 32))
      : clip.speed;
    const key = JSON.stringify([sha, start, offset, way, keepPitch, rate, sound]);
    const kept = this.chains.get(clip.id);
    if (kept?.key === key) return kept.chain;
    let noise: Float64Array | null = null;
    if (sound.noise && !sound.noise.off) {
      const name = `${sha}:${speed}:${rate}`;
      let learned = this.noises.get(name);
      if (!learned) {
        learned = this.learn(clip, duration, reader, rate);
        this.noises.set(name, learned);
        learned.catch(() => this.noises.delete(name));
      }
      noise = await learned;
    }
    const chain = new Chain(sound, rate, noise);
    this.chains.set(clip.id, { key, chain });
    return chain;
  }

  /** Listens to the whole file, or to parts spread evenly over a long one. */
  private async learn(clip: AudioClip, duration: number, reader: PcmReader, rate: number) {
    const { place: _, keepPitch: __, ...rest } = clip;
    // Along a curve the file is heard at every speed; its noise is learned at its own.
    const speed = isWarped(clip) ? 1 : clip.speed;
    const file = { ...rest, start: 0, end: duration / speed, offset: 0, speed, loop: false };
    const profile = new NoiseProfile();
    const all = Math.floor(file.end * rate);
    const piece = Math.max(FRAME, Math.round(rate * LISTEN));
    const count = Math.min(PARTS, Math.max(1, Math.floor(all / piece)));
    for (let i = 0; i < count; i++) {
      const from = Math.floor(((all - piece) * i) / Math.max(1, count - 1));
      profile.add(
        await this.dry(
          file,
          duration,
          reader,
          rate,
          Math.max(0, from),
          Math.min(all, from + piece),
        ),
      );
      // Playing sound and the interface go on meanwhile.
      await new Promise((done) => setTimeout(done));
    }
    return profile.finish();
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
    this.chains.clear();
    this.noises.clear();
    this.missing.clear();
  }
}
