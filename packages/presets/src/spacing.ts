export interface SpacingPreset {
  id: string;
  name: string;
  base: number;
}

export const SPACING_PRESETS: readonly SpacingPreset[] = [
  { id: "compact", name: "Compact", base: 3 },
  { id: "regular", name: "Regular", base: 4 },
  { id: "airy", name: "Airy", base: 5 },
];

export interface RadiusPreset {
  id: string;
  name: string;
  values: Readonly<Record<string, number>>;
}

export const RADIUS_PRESETS: readonly RadiusPreset[] = [
  { id: "sharp", name: "Sharp", values: { none: 0, sm: 0, md: 2, lg: 4, full: 9999 } },
  { id: "soft", name: "Soft", values: { none: 0, sm: 6, md: 10, lg: 16, full: 9999 } },
  { id: "round", name: "Round", values: { none: 0, sm: 10, md: 16, lg: 28, full: 9999 } },
];
