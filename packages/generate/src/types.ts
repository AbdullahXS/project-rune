import type { ColorValue } from "./draw.ts";

export type SettingValue = number | boolean | string;
export type Settings = Record<string, SettingValue>;

export type Setting =
  | {
      key: string;
      label: string;
      type: "number";
      min: number;
      max: number;
      step: number;
      value: number;
    }
  | { key: string; label: string; type: "choice"; options: [string, string][]; value: string }
  | { key: string; label: string; type: "toggle"; value: boolean }
  | { key: string; label: string; type: "text"; max: number; value: string };

export type Category =
  "Patterns" | "Shapes" | "Decoration" | "Scenes" | "Logo marks" | "Codes" | "Textures";

interface Base {
  id: string;
  version: number;
  label: string;
  category: Category;
  settings: Setting[];
  /** Ground first, then the inks. */
  colors: string[];
}

export interface VectorGenerator extends Base {
  kind: "vector";
  draw(input: {
    settings: Settings;
    seed: number;
    colors: ColorValue[];
    width: number;
    height: number;
  }): import("./draw.ts").Drawing;
}

export interface RasterGenerator extends Base {
  kind: "raster";
  /** The result repeats without a seam. */
  tileable: boolean;
  /** Fills `data` (RGBA), yielding the share done so that the caller can stop it. */
  paint(input: {
    settings: Settings;
    seed: number;
    colors: [number, number, number][];
    width: number;
    height: number;
    data: Uint8ClampedArray;
  }): Generator<number, void>;
}

export type AnyGenerator = VectorGenerator | RasterGenerator;

// Short forms for writing settings.
export const num = (
  key: string,
  label: string,
  min: number,
  max: number,
  value: number,
  step = 1,
): Setting => ({ key, label, type: "number", min, max, step, value });
export const choice = (
  key: string,
  label: string,
  options: [string, string][],
  value = options[0]?.[0] ?? "",
): Setting => ({ key, label, type: "choice", options, value });
export const toggle = (key: string, label: string, value: boolean): Setting => ({
  key,
  label,
  type: "toggle",
  value,
});
export const text = (key: string, label: string, value: string, max = 3): Setting => ({
  key,
  label,
  type: "text",
  max,
  value,
});
