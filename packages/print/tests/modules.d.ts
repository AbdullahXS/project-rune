// Decoders used only by the tests, which ship no types of their own.
declare module "omggif" {
  export class GifReader {
    constructor(data: Uint8Array);
    width: number;
    height: number;
    numFrames(): number;
    frameInfo(i: number): { delay: number; width: number; disposal: number };
    decodeAndBlitFrameRGBA(i: number, pixels: Uint8Array): void;
  }
}
declare module "pngjs" {
  export const PNG: {
    sync: {
      read(
        data: Uint8Array,
        options?: { checkCRC: boolean },
      ): { width: number; height: number; data: Uint8Array };
    };
  };
}
declare module "jsdom" {
  export class JSDOM {
    constructor(html: string);
    window: { DOMParser: typeof DOMParser };
  }
}
