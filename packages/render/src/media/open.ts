/** Opening a media file. Both the probe at import and playback go through here. */
import {
  ADTS,
  BlobSource,
  FLAC,
  Input,
  MATROSKA,
  MP3,
  MP4,
  OGG,
  QTFF,
  WAVE,
  WEBM,
} from "mediabunny";
import { decodeStretches } from "./stretches.ts";

/**
 * Only self-contained files: playlist formats could name other files or addresses, and nothing
 * here may reach out.
 */
const FORMATS = [MP4, QTFF, MATROSKA, WEBM, MP3, WAVE, OGG, FLAC, ADTS];

export function openInput(file: Blob): Input {
  decodeStretches();
  return new Input({ source: new BlobSource(file), formats: FORMATS });
}

/**
 * The timestamp that counts as second 0 of a file. Some recordings start late; samples before
 * zero (encoder priming) are never heard.
 */
export async function startOf(input: Input): Promise<number> {
  return Math.max(0, await input.getFirstTimestamp());
}
