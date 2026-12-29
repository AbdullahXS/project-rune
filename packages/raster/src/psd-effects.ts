/** Shadow, glow and outline between Photoshop's layer effects and those kept here. */
import type { LayerEffectsInfo, BlendMode as PsdBlend, UnitsValue } from "ag-psd";
import { hexToRgb } from "./adjust.ts";
import { psdColour } from "./file-colour.ts";
import type { Effect } from "./filters/effect-types.ts";

const within = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const isOn = <T extends { enabled?: boolean }>(e: T | undefined): e is T =>
  Boolean(e && e.enabled !== false);

export interface ReadEffects {
  effects: Effect[];
  /** There are more that have nothing like them here. */
  dropped: boolean;
  /** Something was kept in a simpler form. */
  changed: boolean;
}

/** `colour` takes a colour of the file to sRGB. */
export function effectsFromPsd(
  fx: LayerEffectsInfo,
  globalAngle = 120,
  colour: (hex: string) => string = (hex) => hex,
): ReadEffects {
  const out: ReadEffects = { effects: [], dropped: false, changed: false };
  if (fx.disabled) return out;
  const size = (u: UnitsValue | undefined, max: number) =>
    within(Math.round((u?.value ?? 0) * (fx.scale || 1) * 10) / 10, 0, max);
  const look = (
    e: { color?: Parameters<typeof psdColour>[0]; opacity?: number; blendMode?: PsdBlend },
    otherwise: string,
    plain: readonly PsdBlend[],
  ) => {
    const found = psdColour(e.color)?.slice(0, 7).toLowerCase();
    if (e.blendMode && !plain.includes(e.blendMode)) out.changed = true;
    return {
      on: true,
      color: found ? colour(found) : otherwise,
      opacity: within(e.opacity ?? 0.75, 0, 1),
    };
  };
  for (const e of (fx.dropShadow ?? []).filter(isOn)) {
    const angle = (e.useGlobalLight ? globalAngle : (e.angle ?? 120)) % 360;
    // Black multiplies to the same as it covers.
    const shown = look(e, "#000000", ["normal", "multiply"]);
    if (e.blendMode === "multiply" && shown.color !== "#000000") out.changed = true;
    out.effects.push({
      type: "shadow",
      ...shown,
      angle: Math.round(angle > 180 ? angle - 360 : angle < -180 ? angle + 360 : angle),
      distance: size(e.distance, 500),
      size: size(e.size, 250),
    });
    if (e.choke?.value) out.changed = true;
  }
  if (isOn(fx.outerGlow)) {
    const e = fx.outerGlow;
    if (e.gradient || (e.color === undefined && !e.gradient)) out.changed = true;
    out.effects.push({
      type: "glow",
      ...look(e, "#ffffff", ["normal"]),
      size: size(e.size, 250),
    });
  }
  for (const e of (fx.stroke ?? []).filter(isOn)) {
    if ((e.fillType ?? "color") !== "color") {
      out.dropped = true;
      continue;
    }
    out.effects.push({
      type: "outline",
      ...look({ ...e, opacity: e.opacity ?? 1 }, "#000000", ["normal"]),
      size: size(e.size, 250),
      position: e.position === "center" ? "centre" : (e.position ?? "outside"),
    });
  }
  // More than anybody draws; a file from a stranger may say otherwise.
  if (out.effects.length > 10) {
    out.effects.length = 10;
    out.dropped = true;
  }
  const others = [
    fx.innerShadow,
    fx.innerGlow,
    fx.bevel,
    fx.solidFill,
    fx.satin,
    fx.gradientOverlay,
    fx.patternOverlay,
  ].flat() as ({ enabled?: boolean } | undefined)[];
  if (others.some(isOn)) out.dropped = true;
  return out;
}

const pixels = (value: number): UnitsValue => ({ units: "Pixels", value });

/** `colour` takes a colour from sRGB into the one of the file. */
export function effectsToPsd(
  list: readonly Effect[],
  colour: (hex: string) => string = (hex) => hex,
): LayerEffectsInfo | undefined {
  if (list.length === 0) return undefined;
  const look = (e: Effect) => {
    const [r, g, b] = hexToRgb(colour(e.color)).map((v) => Math.round(v * 255)) as [
      number,
      number,
      number,
    ];
    return {
      present: true,
      showInDialog: true,
      enabled: e.on,
      color: { r, g, b },
      opacity: e.opacity,
      blendMode: "normal" as const,
    };
  };
  const out: LayerEffectsInfo = { disabled: false, scale: 1 };
  for (const e of list) {
    if (e.type === "shadow") {
      out.dropShadow = [
        ...(out.dropShadow ?? []),
        {
          ...look(e),
          angle: e.angle,
          useGlobalLight: false,
          distance: pixels(e.distance),
          size: pixels(e.size),
          choke: pixels(0),
          antialiased: false,
          layerConceals: true,
        },
      ];
    } else if (e.type === "glow") {
      // Photoshop has one glow for a layer; the last one lies on top here.
      out.outerGlow = {
        ...look(e),
        size: pixels(e.size),
        choke: pixels(0),
        source: "edge",
        technique: "softer",
        antialiased: false,
        noise: 0,
        range: 50,
        jitter: 0,
      };
    } else {
      out.stroke = [
        ...(out.stroke ?? []),
        {
          ...look(e),
          size: pixels(e.size),
          position: e.position === "centre" ? "center" : e.position,
          fillType: "color",
          overprint: false,
        },
      ];
    }
  }
  return out;
}
