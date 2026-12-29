import { type InputVideoTrack, VideoSample } from "mediabunny";
import { hdrKind, toNormal } from "./hdr.ts";

export type Retag = (sample: VideoSample) => Promise<VideoSample>;

/**
 * Some decoders hand out full-range frames labelled BT.601 whatever the file says, which shifts
 * BT.709 footage's colours. Such frames are given the file's own tags back. HDR footage comes out
 * at normal brightness.
 */
export async function retagger(track: InputVideoTrack): Promise<Retag> {
  const declared = await track.getColorSpace();
  if (hdrKind(declared)) {
    return async (sample) => {
      // Where the decoder keeps the raw values to itself, the browser's own conversion is shown.
      const normal = await toNormal(sample, declared).catch(() => null);
      if (normal) sample.close();
      return normal ?? sample;
    };
  }
  return async (sample) => {
    const { format } = sample;
    if (!format || !declared.fullRange || !declared.matrix) return sample;
    if (sample.colorSpace.matrix === declared.matrix) return sample;
    try {
      const data = new Uint8Array(sample.allocationSize());
      const layout = await sample.copyTo(data);
      return new VideoSample(data, {
        format,
        layout,
        codedWidth: sample.visibleRect.width,
        codedHeight: sample.visibleRect.height,
        displayWidth: sample.squarePixelWidth,
        displayHeight: sample.squarePixelHeight,
        rotation: sample.rotation,
        flip: sample.flip,
        timestamp: sample.timestamp,
        duration: sample.duration,
        colorSpace: declared,
      });
    } finally {
      sample.close();
    }
  };
}
