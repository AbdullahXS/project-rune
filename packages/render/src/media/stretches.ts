/**
 * Sound for browsers that have no decoder for single packets: Safari before 26, and Firefox on
 * phones. They can decode whole files, so each stretch of a few seconds becomes a small file of
 * its own. It begins some packets early, because a decoder is not right from its first packet on.
 */
import {
  AdtsOutputFormat,
  type AudioCodec,
  AudioSample,
  BufferTarget,
  CustomAudioDecoder,
  EncodedAudioPacketSource,
  type EncodedPacket,
  FlacOutputFormat,
  Mp3OutputFormat,
  Mp4OutputFormat,
  OggOutputFormat,
  Output,
  type OutputFormat,
  registerDecoder,
} from "mediabunny";

/** Seconds in one stretch. */
const LENGTH = 4;
/**
 * Seconds heard twice, and the fewest packets for it. Opus tells the loudness of a packet by the one
 * before: after 0.12 s Firefox was still 3 % off, which is a faint click at each joint.
 */
const EARLY = 0.5;
const EARLY_PACKETS = 6;

/** The packets at the end of a stretch that the next one begins with. */
export function runUp<T extends { timestamp: number }>(packets: readonly T[], end: number): T[] {
  const from = packets.findIndex((p) => p.timestamp > end - EARLY);
  const first = from < 0 ? packets.length : Math.max(0, from - 1);
  return packets.slice(Math.max(0, Math.min(first, packets.length - EARLY_PACKETS)));
}

const mp4 = () => new Mp4OutputFormat({ fastStart: "in-memory" });
const ogg = () => new OggOutputFormat();
/** The plainest file for each codec first; which of them a browser reads is found by trying. */
const FILES: Partial<Record<AudioCodec, readonly (() => OutputFormat)[]>> = {
  aac: [() => new AdtsOutputFormat(), mp4],
  mp3: [() => new Mp3OutputFormat({ xingHeader: false })],
  opus: [ogg, mp4],
  vorbis: [ogg],
  flac: [() => new FlacOutputFormat(), mp4],
};
const works = new Map<AudioCodec, () => OutputFormat>();

async function fileOf(
  format: OutputFormat,
  codec: AudioCodec,
  config: AudioDecoderConfig,
  packets: readonly EncodedPacket[],
): Promise<ArrayBuffer> {
  const target = new BufferTarget();
  const output = new Output({ format, target });
  const source = new EncodedAudioPacketSource(codec);
  output.addAudioTrack(source);
  await output.start();
  const start = packets[0]?.timestamp ?? 0;
  for (const [i, packet] of packets.entries()) {
    const own = packet.clone({ timestamp: packet.timestamp - start });
    await source.add(own, i ? undefined : { decoderConfig: config });
  }
  await output.finalize();
  return target.buffer as ArrayBuffer;
}

/**
 * Which part of a decoded stretch to keep, in frames of the answer. `asked` frames went in and the
 * first `early` of them were heard before. A decoder that gives fewer has left out its beginning;
 * one that gives more has added to the end.
 */
export function keptFrames(asked: number, early: number, given: number) {
  const left = Math.max(0, asked - given);
  const from = Math.max(0, early - left);
  return { from, to: Math.min(given, asked - left), at: from + left };
}

class StretchDecoder extends CustomAudioDecoder {
  static override supports(codec: AudioCodec): boolean {
    return codec in FILES;
  }
  private packets: EncodedPacket[] = [];
  /** How many of them were part of the last stretch. */
  private early = 0;
  private context: OfflineAudioContext | null = null;

  init() {
    // At the file's own rate, or the answer would be made to fit another one.
    this.context = new OfflineAudioContext(1, 1, this.config.sampleRate);
  }

  async decode(packet: EncodedPacket) {
    this.packets.push(packet);
    const first = this.packets[this.early] as EncodedPacket;
    if (packet.timestamp + packet.duration - first.timestamp >= LENGTH) await this.turn();
  }

  async flush() {
    if (this.packets.length > this.early) await this.turn();
    this.packets = [];
    this.early = 0;
  }

  close() {
    this.packets = [];
    this.context = null;
  }

  private async decoded(): Promise<AudioBuffer> {
    const { codec, config, packets } = this;
    const known = works.get(codec);
    let failure: unknown;
    for (const format of known ? [known] : (FILES[codec] ?? [])) {
      try {
        const file = await fileOf(format(), codec, config, packets);
        const buffer = await (this.context as OfflineAudioContext).decodeAudioData(file);
        works.set(codec, format);
        return buffer;
      } catch (error) {
        failure = error;
      }
    }
    throw failure;
  }

  private async turn() {
    const { packets, early } = this;
    const first = packets[0] as EncodedPacket;
    const own = packets[early] as EncodedPacket;
    const last = packets.at(-1) as EncodedPacket;
    const buffer = await this.decoded();
    if (!this.context) return;
    const rate = buffer.sampleRate;
    const { from, to, at } = keptFrames(
      Math.round((last.timestamp + last.duration - first.timestamp) * rate),
      Math.round((own.timestamp - first.timestamp) * rate),
      buffer.length,
    );
    if (to > from) {
      const { numberOfChannels } = buffer;
      const data = new Float32Array((to - from) * numberOfChannels);
      for (let c = 0; c < numberOfChannels; c++) {
        data.set(buffer.getChannelData(c).subarray(from, to), c * (to - from));
      }
      this.onSample(
        new AudioSample({
          data,
          format: "f32-planar",
          numberOfChannels,
          sampleRate: rate,
          timestamp: first.timestamp + at / rate,
        }),
      );
    }
    this.packets = runUp(packets, last.timestamp + last.duration);
    this.early = this.packets.length;
  }
}

let ready = false;
/** Before the first file is opened. Does nothing where the browser decodes packets itself. */
export function decodeStretches(): void {
  if (ready) return;
  ready = true;
  if (typeof AudioDecoder !== "undefined" || typeof OfflineAudioContext === "undefined") return;
  registerDecoder(StretchDecoder);
}
