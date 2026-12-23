import { type InputVideoTrack, VideoSample } from "mediabunny";

export type Retag = (sample: VideoSample) => Promise<VideoSample>;

/**
 * Some decoders hand out full-range frames labelled BT.601 whatever the file says, which shifts
 * BT.709 footage's colours. Such frames are given the file's own tags back.
 */
export async function retagger(track: InputVideoTrack): Promise<Retag> {
  const declared = await track.getColorSpace();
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
