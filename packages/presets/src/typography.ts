export interface FontChoice {
  family: string;
  weights: readonly number[];
  fallback: "sans-serif" | "serif" | "monospace";
}

export interface TypePairing {
  id: string;
  name: string;
  tags: readonly string[];
  display: FontChoice;
  body: FontChoice;
  mono?: FontChoice;
}

const sans = (family: string, weights: readonly number[]): FontChoice => ({
  family,
  weights,
  fallback: "sans-serif",
});
const serif = (family: string, weights: readonly number[]): FontChoice => ({
  family,
  weights,
  fallback: "serif",
});
const mono = (family: string, weights: readonly number[]): FontChoice => ({
  family,
  weights,
  fallback: "monospace",
});

const BODY = [400, 500, 600, 700] as const;

/** Google Fonts families only (the compiler's `googleFontsHref` loads them by family + weights). */
export const TYPE_PAIRINGS: readonly TypePairing[] = [
  {
    id: "inter-neutral",
    name: "Inter, neutral UI",
    tags: ["neutral", "saas", "clean"],
    display: sans("Inter", [600, 700]),
    body: sans("Inter", [400, 500, 600]),
    mono: mono("JetBrains Mono", [400]),
  },
  {
    id: "playfair-source",
    name: "Playfair & Source Sans",
    tags: ["editorial", "serif", "classic"],
    display: serif("Playfair Display", [600, 700, 800]),
    body: sans("Source Sans 3", BODY),
    mono: mono("Source Code Pro", [400]),
  },
  {
    id: "space-grotesk-dm",
    name: "Space Grotesk & DM Sans",
    tags: ["tech", "modern", "startup"],
    display: sans("Space Grotesk", [500, 600, 700]),
    body: sans("DM Sans", BODY),
    mono: mono("Space Mono", [400, 700]),
  },
  {
    id: "fraunces-inter",
    name: "Fraunces & Inter",
    tags: ["warm", "serif", "brand"],
    display: serif("Fraunces", [600, 700]),
    body: sans("Inter", [400, 500, 600]),
    mono: mono("JetBrains Mono", [400]),
  },
  {
    id: "sora-manrope",
    name: "Sora & Manrope",
    tags: ["geometric", "modern", "fintech"],
    display: sans("Sora", [600, 700]),
    body: sans("Manrope", BODY),
    mono: mono("Fira Code", [400]),
  },
  {
    id: "dm-serif-sans",
    name: "DM Serif Display & DM Sans",
    tags: ["classic", "serif", "elegant"],
    display: serif("DM Serif Display", [400]),
    body: sans("DM Sans", BODY),
    mono: mono("DM Mono", [400, 500]),
  },
  {
    id: "poppins-nunito",
    name: "Poppins & Nunito Sans",
    tags: ["friendly", "round", "consumer"],
    display: sans("Poppins", [500, 600, 700]),
    body: sans("Nunito Sans", [400, 600, 700]),
    mono: mono("Roboto Mono", [400]),
  },
  {
    id: "archivo-poster",
    name: "Archivo Black & Archivo",
    tags: ["bold", "poster", "impact"],
    display: sans("Archivo Black", [400]),
    body: sans("Archivo", BODY),
    mono: mono("IBM Plex Mono", [400]),
  },
  {
    id: "cormorant-proza",
    name: "Cormorant & Proza Libre",
    tags: ["elegant", "fashion", "serif"],
    display: serif("Cormorant Garamond", [500, 600, 700]),
    body: sans("Proza Libre", BODY),
    mono: mono("Courier Prime", [400]),
  },
  {
    id: "syne-work",
    name: "Syne & Work Sans",
    tags: ["art", "studio", "expressive"],
    display: sans("Syne", [600, 700, 800]),
    body: sans("Work Sans", BODY),
    mono: mono("Space Mono", [400]),
  },
  {
    id: "bricolage-inter",
    name: "Bricolage Grotesque & Inter",
    tags: ["character", "agency", "modern"],
    display: sans("Bricolage Grotesque", [600, 700, 800]),
    body: sans("Inter", [400, 500, 600]),
    mono: mono("JetBrains Mono", [400]),
  },
  {
    id: "plex-technical",
    name: "IBM Plex",
    tags: ["technical", "enterprise", "docs"],
    display: sans("IBM Plex Sans", [500, 600, 700]),
    body: sans("IBM Plex Sans", [400, 500, 600]),
    mono: mono("IBM Plex Mono", [400, 500]),
  },
  {
    id: "merriweather-pair",
    name: "Merriweather & Merriweather Sans",
    tags: ["bookish", "serif", "readable"],
    display: serif("Merriweather", [700, 900]),
    body: sans("Merriweather Sans", BODY),
    mono: mono("Inconsolata", [400]),
  },
  {
    id: "outfit-clean",
    name: "Outfit",
    tags: ["geometric", "clean", "minimal"],
    display: sans("Outfit", [600, 700]),
    body: sans("Outfit", [400, 500, 600]),
    mono: mono("Fira Code", [400]),
  },
  {
    id: "jakarta-startup",
    name: "Plus Jakarta Sans",
    tags: ["startup", "friendly", "product"],
    display: sans("Plus Jakarta Sans", [600, 700, 800]),
    body: sans("Plus Jakarta Sans", [400, 500, 600]),
    mono: mono("Roboto Mono", [400]),
  },
  {
    id: "unbounded-manrope",
    name: "Unbounded & Manrope",
    tags: ["futuristic", "bold", "web3"],
    display: sans("Unbounded", [600, 700]),
    body: sans("Manrope", BODY),
    mono: mono("JetBrains Mono", [400]),
  },
  {
    id: "instrument-pair",
    name: "Instrument Serif & Instrument Sans",
    tags: ["fashion", "editorial", "refined"],
    display: serif("Instrument Serif", [400]),
    body: sans("Instrument Sans", BODY),
    mono: mono("DM Mono", [400]),
  },
  {
    id: "baskerville-karla",
    name: "Libre Baskerville & Karla",
    tags: ["heritage", "serif", "literary"],
    display: serif("Libre Baskerville", [400, 700]),
    body: sans("Karla", BODY),
    mono: mono("Courier Prime", [400]),
  },
];

export interface TypeScalePreset {
  id: string;
  name: string;
  ratio: number;
  baseSize: number;
}

export const TYPE_SCALES: readonly TypeScalePreset[] = [
  { id: "minor-third", name: "Minor third (1.2), compact", ratio: 1.2, baseSize: 16 },
  { id: "major-third", name: "Major third (1.25), balanced", ratio: 1.25, baseSize: 17 },
  { id: "perfect-fourth", name: "Perfect fourth (1.333), editorial", ratio: 1.333, baseSize: 17 },
  {
    id: "augmented-fourth",
    name: "Augmented fourth (1.414), bold",
    ratio: Math.SQRT2,
    baseSize: 17,
  },
  { id: "perfect-fifth", name: "Perfect fifth (1.5), dramatic", ratio: 1.5, baseSize: 18 },
];
