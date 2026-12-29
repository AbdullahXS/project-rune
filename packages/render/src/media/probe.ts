/**
 * What a file is, read from its bytes, and whether this device can play it. Loaded on demand by
 * the importer, without the renderer.
 */
import {
  ADTS,
  AudioSampleSink,
  FLAC,
  type Input,
  type InputAudioTrack,
  type InputVideoTrack,
  MATROSKA,
  MP3,
  MP4,
  OGG,
  QTFF,
  VideoSampleSink,
  WAVE,
  WEBM,
} from "mediabunny";
import { type Hdr, hdrKind } from "../footage/hdr.ts";
import { openInput, startOf } from "./open.ts";

export type VideoMime = "video/mp4" | "video/webm" | "video/quicktime" | "video/x-matroska";
export type AudioMime =
  | "audio/mpeg"
  | "audio/mp4"
  | "audio/aac"
  | "audio/wav"
  | "audio/ogg"
  | "audio/flac"
  | "audio/webm";

export type MediaProbe =
  | {
      kind: "video";
      mime: VideoMime;
      duration: number;
      /** As shown: after the rotation and pixel shape stored in the file. */
      width: number;
      height: number;
      /** Average; footage may have a variable rate. */
      fps: number;
      hasAudio: boolean;
    }
  | { kind: "audio"; mime: AudioMime; duration: number };

/** Why a file was refused, in a sentence that can be shown after its name. */
export class MediaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaError";
  }
}

const UNREADABLE = "is not a video or sound file Rune can read, or it is damaged.";

async function mimes(input: Input): Promise<[VideoMime, AudioMime]> {
  const format = await input.getFormat();
  if (format === MP4) return ["video/mp4", "audio/mp4"];
  if (format === QTFF) return ["video/quicktime", "audio/mp4"];
  if (format === WEBM) return ["video/webm", "audio/webm"];
  if (format === MATROSKA) return ["video/x-matroska", "audio/webm"];
  const audio = new Map<unknown, AudioMime>([
    [MP3, "audio/mpeg"],
    [WAVE, "audio/wav"],
    [OGG, "audio/ogg"],
    [FLAC, "audio/flac"],
    [ADTS, "audio/aac"],
  ]).get(format);
  if (!audio) throw new MediaError(UNREADABLE);
  return ["video/mp4", audio];
}

const codecName = (track: InputVideoTrack | InputAudioTrack) =>
  String(track.codec ?? track.internalCodecId ?? "unknown format").toUpperCase();

/** A decoder may claim a codec and still fail, so one sample is really decoded. */
async function decodes(track: InputVideoTrack | InputAudioTrack): Promise<boolean> {
  try {
    if (!(await track.canDecode())) return false;
    // In order from the start: a lookup by time finds nothing before the first decoded sample,
    // which for Opus lies after the first packet.
    const samples = track.isVideoTrack()
      ? new VideoSampleSink(track).samples()
      : new AudioSampleSink(track as InputAudioTrack).samples();
    const { value } = await samples.next();
    value?.close();
    await samples.return(undefined);
    return value !== undefined;
  } catch {
    return false;
  }
}

export async function probeMedia(file: Blob): Promise<MediaProbe> {
  const input = openInput(file);
  try {
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    if (!video && !audio) throw new MediaError(UNREADABLE);
    const [videoMime, audioMime] = await mimes(input);
    if (video && !(await decodes(video))) {
      if (typeof VideoDecoder === "undefined") {
        throw new MediaError("is a video, which this browser cannot take apart into frames.");
      }
      throw new MediaError(
        `has video this device cannot decode (${codecName(video)}). Convert it to H.264 MP4 or VP9 WebM and import it again.`,
      );
    }
    if (audio && !(await decodes(audio))) {
      if (typeof AudioDecoder === "undefined" && typeof OfflineAudioContext === "undefined") {
        throw new MediaError(
          `has ${codecName(audio)} sound, which this browser cannot decode. Convert it to WAV and import it again.`,
        );
      }
      throw new MediaError(
        `has sound this device cannot decode (${codecName(audio)}). Convert the sound to AAC, Opus or WAV and import it again.`,
      );
    }
    const duration = (await input.computeDuration()) - (await startOf(input));
    if (!(duration >= 0.001 && duration <= 360000)) throw new MediaError(UNREADABLE);
    if (!video) return { kind: "audio", mime: audioMime, duration };
    const width = await video.getDisplayWidth();
    const height = await video.getDisplayHeight();
    if (width > 20000 || height > 20000 || width < 1 || height < 1) {
      throw new MediaError("has pictures too large for Rune (more than 20000 px a side).");
    }
    const { averageFrameRate } = await video.computeFrameRateMetrics();
    const fps = Number.isFinite(averageFrameRate) ? averageFrameRate : 30;
    return {
      kind: "video",
      mime: videoMime,
      duration,
      width: Math.round(width),
      height: Math.round(height),
      fps: Math.min(1000, Math.max(0.01, fps)),
      hasAudio: audio !== null,
    };
  } catch (error) {
    if (error instanceof MediaError) throw error;
    throw new MediaError(UNREADABLE);
  } finally {
    input.dispose();
  }
}

/** Which HDR a video was recorded in, or null for usual footage. */
export async function hdrOf(file: Blob): Promise<Hdr | null> {
  const input = openInput(file);
  try {
    const track = await input.getPrimaryVideoTrack();
    return track ? hdrKind(await track.getColorSpace()) : null;
  } finally {
    input.dispose();
  }
}
