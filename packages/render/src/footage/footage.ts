/**
 * The footage a renderer shows: files opened once, one decoder for each moment of a file on
 * screen at the same time, and the textures their frames are drawn into.
 */
import { compositionContents, type RuneDocument } from "@rune/document";
import type { Frame, FrameContent, FrameLayer, Matrix } from "@rune/motion";
import type { Input, InputVideoTrack } from "mediabunny";
import { CanvasTexture, LinearFilter } from "three";
import { centred } from "../bounds.ts";
import { type Canvas2D, context2d, createCanvas } from "../canvas.ts";
import type { Gpu } from "../gpu/gpu.ts";
import { openInput, startOf } from "../media/open.ts";
import type { Part, Placement } from "../sources/sources.ts";
import type { RenderAssets } from "../types.ts";
import { useKey, type VideoUse, videoUses } from "./collect.ts";
import { type Retag, retagger } from "./colour.ts";
import { FrameStream } from "./stream.ts";

interface Opened {
  input: Input;
  track: InputVideoTrack;
  /** Timestamp of second 0, and of the first frame. */
  origin: number;
  first: number;
  /** Added to a time before looking for its frame: the container rounds timestamps. */
  slack: number;
  retag: Retag;
}

interface Picture {
  canvas: OffscreenCanvas;
  context: Canvas2D;
  texture: CanvasTexture;
  /** Which frame is drawn, and how it was moved. */
  drawn: string;
}

interface Decoder {
  sha: string;
  stream: FrameStream;
  used: number;
  picture?: Picture | undefined;
}

/** Transparent texels around the frame, so its edges stay smooth when it is turned. */
const PAD = 2;
/** Frames a decoder is kept after its footage left the screen. */
const IDLE = 90;

/** Draws a frame into its place in the texture; a stabilised one stays inside that place. */
function drawFrame(
  context: Canvas2D,
  sample: NonNullable<FrameStream["current"]>,
  width: number,
  height: number,
  steady: Matrix | undefined,
  box: { width: number; height: number },
) {
  context.imageSmoothingQuality = "high";
  context.clearRect(0, 0, width + PAD * 2, height + PAD * 2);
  if (!steady) return sample.draw(context, PAD, PAD, width, height);
  const [a, b, c, d, e, f] = steady;
  const [sx, sy] = [width / box.width, height / box.height];
  context.save();
  context.beginPath();
  context.rect(PAD, PAD, width, height);
  context.clip();
  context.translate(PAD + width / 2, PAD + height / 2);
  context.scale(sx, sy);
  context.transform(a, b, c, d, e, f);
  sample.draw(context, -box.width / 2, -box.height / 2, box.width, box.height);
  context.restore();
}

const videoAssets = (doc: RuneDocument, compositionId: string) =>
  compositionContents(doc, compositionId).assets.filter((id) => doc.assets[id]?.kind === "video");

const hashOf = (doc: RuneDocument, assetId: string) => {
  const asset = doc.assets[assetId];
  return asset?.kind === "video" ? asset.storage.sha256 : null;
};

export class Footage {
  /** A frame asked for without waiting has arrived, so drawing again shows it. */
  onArrived: (() => void) | null = null;
  private readonly files = new Map<string, Promise<Opened | null>>();
  private readonly opened = new Map<string, Opened>();
  private decoders: Decoder[] = [];
  private shown = new Map<string, Decoder>();
  private turn = 0;
  private disposed = false;

  private readonly host: RenderAssets;
  private readonly gpu: Gpu;

  constructor(host: RenderAssets, gpu: Gpu) {
    this.host = host;
    this.gpu = gpu;
  }

  /** Opens the files a composition shows. Returns what is missing or cannot be played, by name. */
  async prepare(doc: RuneDocument, compositionId: string): Promise<string[]> {
    const problems = new Set<string>();
    await Promise.all(
      videoAssets(doc, compositionId).map(async (assetId) => {
        const asset = doc.assets[assetId];
        if (asset?.kind !== "video") return problems.add(assetId);
        const sha = asset.storage.sha256;
        let file = this.files.get(sha);
        if (!file) {
          file = this.open(assetId);
          this.files.set(sha, file);
        }
        try {
          const opened = await file;
          if (opened) return this.opened.set(sha, opened);
          problems.add(asset.name);
        } catch {
          problems.add(`${asset.name} (cannot be decoded on this device)`);
        }
        // Asked again next time: the file may have arrived.
        this.files.delete(sha);
      }),
    );
    return [...problems];
  }

  private async open(assetId: string): Promise<Opened | null> {
    const proxy = await this.host.proxy?.(assetId);
    const blob = proxy ?? (await this.host.media?.(assetId));
    if (!blob) return null;
    const input = openInput(blob);
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) throw new Error("undecodable");
      const resolution = await track.getTimeResolution();
      const opened = {
        input,
        track,
        // A stand-in's times count from the second 0 of the original.
        origin: proxy ? 0 : await startOf(input),
        first: await track.getFirstTimestamp(),
        slack: Math.min(0.001, 0.5 / resolution) + 1e-6,
        retag: await retagger(track),
      };
      if (this.disposed) {
        input.dispose();
        return null;
      }
      return opened;
    } catch (error) {
      input.dispose();
      throw error;
    }
  }

  /** Gives each moment its decoder: the nearest one behind it, so playing stays sequential. */
  private assign(doc: RuneDocument, uses: VideoUse[]) {
    this.turn++;
    const shown = new Map<string, Decoder>();
    const taken = new Set<Decoder>();
    const requests: { decoder: Decoder; time: number }[] = [];
    for (const use of [...uses].sort((a, b) => a.time - b.time)) {
      const sha = hashOf(doc, use.assetId);
      const file = sha ? this.opened.get(sha) : undefined;
      if (!sha || !file) continue;
      const time = use.time + file.origin + file.slack;
      const cost = (d: Decoder) => {
        const ahead = time - d.stream.time;
        return ahead >= 0 ? ahead : 1e6 - ahead;
      };
      let best: Decoder | undefined;
      for (const d of this.decoders) {
        if (d.sha === sha && !taken.has(d) && (!best || cost(d) < cost(best))) best = d;
      }
      if (!best) {
        best = { sha, stream: new FrameStream(file.track, file.first, file.retag), used: 0 };
        this.decoders.push(best);
      }
      taken.add(best);
      best.used = this.turn;
      shown.set(useKey(use), best);
      requests.push({ decoder: best, time });
    }
    this.shown = shown;
    this.decoders = this.decoders.filter((d) => {
      if (this.turn - d.used <= IDLE) return true;
      this.release(d);
      return false;
    });
    return requests;
  }

  /** Resolves when every frame the picture shows has been decoded. */
  async ready(doc: RuneDocument, frame: Frame): Promise<void> {
    const requests = this.assign(doc, videoUses(frame.layers));
    const seek = ({ decoder, time }: (typeof requests)[number]) =>
      decoder.stream.seek(time).catch((error) => {
        // A decoder dies with the browser's graphics process; the next request starts a new one.
        this.drop(decoder);
        throw error;
      });
    await Promise.all(requests.map(seek));
  }

  /** Asks for the frames without waiting; until they arrive the nearest decoded ones show. */
  want(doc: RuneDocument, frame: Frame): void {
    for (const { decoder, time } of this.assign(doc, videoUses(frame.layers))) {
      decoder.stream.want(
        time,
        () => this.onArrived?.(),
        // The decoder gave up (a damaged stretch); the next request starts it afresh.
        () => this.drop(decoder),
      );
    }
  }

  /** Which frames of the footage a picture shows have been decoded, for whoever keeps the picture. */
  arrived(layers: readonly FrameLayer[]): string {
    return videoUses(layers)
      .map((use) => this.shown.get(useKey(use))?.stream.current?.timestamp ?? "")
      .join();
  }

  /** The frame for one layer, at no more detail than it has or than is seen. */
  parts(
    doc: RuneDocument,
    content: Extract<FrameContent, { type: "video" }>,
    at: Placement,
    scale: readonly [number, number],
  ): Part[] {
    const decoder = this.shown.get(useKey(content));
    const sample = decoder?.stream.current;
    const asset = doc.assets[content.assetId];
    if (!decoder || !sample || asset?.kind !== "video") return [];
    const box = centred(asset.storage);
    const limit = this.gpu.limits.maxSize - PAD * 2;
    // In steps, so that footage changing size does not need a new texture for every picture.
    const seen = 2 ** (Math.ceil(Math.log2(Math.max(scale[0], scale[1], 1e-3)) * 4 - 1e-6) / 4);
    const k = Math.min(
      1,
      seen,
      limit / box.width,
      // A stand-in has no more detail than this.
      sample.displayWidth / box.width,
      limit / box.height,
      Math.sqrt((at.width * at.height * 4) / (box.width * box.height)),
    );
    const width = Math.max(1, Math.round(box.width * k));
    const height = Math.max(1, Math.round(box.height * k));
    let { picture } = decoder;
    if (picture?.canvas.width !== width + PAD * 2 || picture.canvas.height !== height + PAD * 2) {
      this.release(decoder, false);
      const canvas = createCanvas(width + PAD * 2, height + PAD * 2);
      const texture = new CanvasTexture(canvas as unknown as HTMLCanvasElement);
      texture.flipY = false;
      texture.premultiplyAlpha = true;
      texture.generateMipmaps = false;
      texture.minFilter = LinearFilter;
      picture = { canvas, context: context2d(canvas), texture, drawn: "" };
      decoder.picture = picture;
    }
    const drawn = `${sample.timestamp} ${content.steady?.key ?? ""}`;
    if (picture.drawn !== drawn) {
      const begins = sample.timestamp - (this.opened.get(decoder.sha)?.origin ?? 0);
      drawFrame(picture.context, sample, width, height, content.steady?.at(begins), box);
      picture.texture.needsUpdate = true;
      this.gpu.three.initTexture(picture.texture);
      picture.drawn = drawn;
    }
    const sx = width / box.width;
    const sy = height / box.height;
    const rect = {
      x: box.x - PAD / sx,
      y: box.y - PAD / sy,
      width: box.width + (PAD * 2) / sx,
      height: box.height + (PAD * 2) / sy,
    };
    return [{ texture: picture.texture, rect, paint: { type: "own" } }];
  }

  private release(decoder: Decoder, stop = true) {
    decoder.picture?.texture.dispose();
    decoder.picture = undefined;
    if (stop) decoder.stream.dispose();
  }

  private drop(decoder: Decoder) {
    this.release(decoder);
    this.decoders = this.decoders.filter((d) => d !== decoder);
  }

  /** Lets go of every file; the next `prepare` opens them, or their stand-ins, again. */
  reopen(): void {
    for (const d of this.decoders) this.release(d);
    this.decoders = [];
    this.shown.clear();
    for (const file of this.opened.values()) file.input.dispose();
    this.opened.clear();
    this.files.clear();
  }

  /** After a lost graphics context: the textures are gone, the decoders are not. */
  reset(): void {
    for (const d of this.decoders) d.picture = undefined;
  }

  dispose(): void {
    this.disposed = true;
    this.onArrived = null;
    for (const d of this.decoders) this.release(d);
    this.decoders = [];
    this.shown.clear();
    for (const file of this.opened.values()) file.input.dispose();
    this.opened.clear();
    this.files.clear();
  }
}
