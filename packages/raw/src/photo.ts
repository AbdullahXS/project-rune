/** What every decoder delivers: the numbers of the sensor, and what is needed to make sense of them. */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 0 red, 1 green, 2 blue, in a small pattern repeated over the sensor from its first pixel. */
export interface Mosaic {
  width: number;
  height: number;
  colours: Uint8Array;
}

/** Corrections by distance from the middle, 1 being the corner, one factor per step. */
export interface Radial {
  at: Float64Array;
  by: Float64Array;
}

/** A grid of factors over the picture (DNG GainMap), for shading that is not round. */
export interface GainMap {
  top: number;
  left: number;
  bottom: number;
  right: number;
  rowPitch: number;
  colPitch: number;
  plane: number;
  planes: number;
  rows: number;
  cols: number;
  /** Position of the first point and distance between points, as shares of the picture. */
  originV: number;
  originH: number;
  stepV: number;
  stepH: number;
  mapPlanes: number;
  gains: Float32Array;
}

/** r' = r (k0 + k1 r² + k2 r⁴ + k3 r⁶) and a tangential part, r = 1 at the furthest corner. */
export interface Warp {
  /** One for all colours, or one each. */
  planes: { k: [number, number, number, number]; t: [number, number] }[];
  centre: [number, number];
}

/** What the file itself says about its lens's faults. */
export interface LensData {
  /** Where to look for the colour that belongs at a distance: red, green, blue. */
  radial?: [Radial, Radial, Radial];
  warp?: Warp;
  /** Brightening towards the corners. */
  shading?: Radial;
  /** The same as k0…k4 of a polynomial in r², around a point. */
  vignette?: { k: [number, number, number, number, number]; centre: [number, number] };
  gainMaps?: GainMap[];
  /** The part of the sensor that `warp`, `vignette` and `gainMaps` are measured on. */
  area?: Rect;
}

export interface CameraInfo {
  make: string;
  model: string;
  lens?: string;
  iso?: number;
  /** Seconds. */
  shutter?: number;
  aperture?: number;
  /** Millimetres. */
  focal?: number;
  /** As the camera wrote it: "2024:05:17 10:12:40". */
  taken?: string;
}

export interface ColourInfo {
  /** From XYZ to the camera's colours, by row, for one or two kinds of light (kelvin). */
  matrices: { kelvin: number; toCamera: number[] }[];
  /** From balanced camera colours to XYZ (D50), when the file has it: more exact. */
  forward?: { kelvin: number; toXyz: number[] }[];
  /** Factors for red, green and blue that make grey things grey, green 1, as the camera chose. */
  balance: [number, number, number] | null;
  /** The matrix is a stand-in, because this camera is not known. */
  guessed?: boolean;
}

export interface RawPhoto {
  /** Size of the stored sensor, borders included. */
  width: number;
  height: number;
  samples: Uint16Array;
  /** 3 when the file already holds three colours for each pixel. */
  planes: 1 | 3;
  mosaic: Mosaic | null;
  /** The part that is the picture. */
  active: Rect;
  /** Value of no light, in a pattern from the first pixel; for three planes one value each. */
  black: { width: number; height: number; values: Float64Array };
  /** Value of full light. */
  white: number;
  camera: CameraInfo;
  colour: ColourInfo;
  /** As in EXIF, 1 to 8. */
  orientation: number;
  /** Stops the maker wants added. */
  baseline: number;
  lens: LensData | null;
  /** The JPEG inside the file. */
  preview: { at: number; bytes: number } | null;
  /** Things a person should know, such as a damaged part. */
  notes: string[];
}

export const RGGB = (order: "RGGB" | "BGGR" | "GRBG" | "GBRG"): Mosaic => ({
  width: 2,
  height: 2,
  colours: Uint8Array.from(order, (c) => "RGB".indexOf(c)),
});
export const flatBlack = (value: number): RawPhoto["black"] => ({
  width: 1,
  height: 1,
  values: Float64Array.of(value),
});
/** Four values in the order of the pixels: first row, second row. */
export const quadBlack = (values: readonly number[]): RawPhoto["black"] => ({
  width: 2,
  height: 2,
  values: Float64Array.from(values),
});
export const PART_LOST = "Part of this file is damaged; that part of the picture is missing.";
