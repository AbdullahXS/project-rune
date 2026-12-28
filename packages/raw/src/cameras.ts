/** Matrices of known cameras, and stand-ins for the others. */
import { CAMERAS } from "./cameras.data.ts";
import type { ColourInfo } from "./photo.ts";

export interface KnownCamera {
  black: number;
  white: number;
  toCamera: number[];
}

/** Makers and the table do not agree on spaces: "E-M1MarkII", "E-M1Mark II". */
const squeezed = (name: string) => name.toLowerCase().replaceAll(" ", "");

let known: Map<string, KnownCamera> | null = null;
function table(): Map<string, KnownCamera> {
  if (known) return known;
  known = new Map();
  for (const line of CAMERAS.trim().split("\n")) {
    const [name, black, white, matrix] = line.split("|") as [string, string, string, string];
    if (known.has(squeezed(name))) continue;
    known.set(squeezed(name), {
      black: Number(black),
      white: Number(white),
      toCamera: matrix.split(",").map((v) => Number(v) / 10000),
    });
  }
  return known;
}

/** "NIKON CORPORATION", "NIKON D610" and similar, as the table spells them. */
export function cameraName(make: string, model: string): string {
  const maker =
    [
      "Canon",
      "Nikon",
      "Sony",
      "Fujifilm",
      "Olympus",
      "Panasonic",
      "Pentax",
      "Leica",
      "Samsung",
    ].find((m) => `${make} ${model}`.toLowerCase().includes(m.toLowerCase())) ??
    (/^om d/i.test(make)
      ? "Olympus"
      : /ricoh/i.test(make) && /pentax/i.test(model)
        ? "Pentax"
        : make);
  const bare = model.toLowerCase().startsWith(maker.toLowerCase())
    ? model.slice(maker.length).trim()
    : model;
  return `${maker} ${bare}`;
}

/** The longest entry that the name begins with, up to a letter or number: a 5D is no 5D Mark IV. */
export function findCamera(make: string, model: string): KnownCamera | null {
  const name = squeezed(cameraName(make, model));
  let best: KnownCamera | null = null;
  let length = 0;
  for (const [key, camera] of table()) {
    if (key.length <= length || !name.startsWith(key)) continue;
    if (/[a-z0-9]/.test(name[key.length] ?? "")) continue;
    best = camera;
    length = key.length;
  }
  return best;
}

/** Closest relatives of cameras that are too new for the table, by maker. */
const RELATIVES: [RegExp, string][] = [
  [/^canon/, "canon eos 5d mark iv"],
  [/^nikon/, "nikon d850"],
  [/^sony/, "sony ilce-7m3"],
  [/^fujifilm/, "fujifilm x-t2"],
  [/^olympus/, "olympus e-m1markii"],
  [/^panasonic/, "panasonic dc-g9"],
  [/^pentax/, "pentax k-1"],
  [/^leica/, "leica m (typ 240)"],
];

export function colourOf(make: string, model: string, balance: ColourInfo["balance"]): ColourInfo {
  const own = findCamera(make, model);
  const name = cameraName(make, model).toLowerCase();
  const relative = RELATIVES.find(([is]) => is.test(name))?.[1];
  const camera = own ?? (relative ? table().get(squeezed(relative)) : undefined);
  return {
    // Without any relative: XYZ to linear sRGB, as if the sensor saw like a screen shows.
    matrices: [
      {
        kelvin: 6504,
        toCamera: camera?.toCamera ?? [
          3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057,
        ],
      },
    ],
    balance,
    ...(!own && { guessed: true }),
  };
}
