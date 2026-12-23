/** An element's background paints as CSS. Every value is checked here again, like all other styles. */
import {
  type BackgroundLayer,
  BLEND_MODE_VALUES,
  backgroundLayersOf,
  type FillGradient,
  type StyleProps,
} from "@rune/document";

interface Helpers {
  color(value: unknown): string | null;
  /** The quoted-string body of a safe picture address, or null. */
  url(assetId: string): string | null;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const short = (v: number) => String(Math.round(v * 1000) / 1000);

/** A checked colour with its opacity multiplied. A design-system colour stays linked. */
export function faded(color: string, opacity: number | undefined): string {
  if (!finite(opacity) || opacity >= 1 || color === "transparent") return color;
  const by = Math.max(0, opacity);
  if (!color.startsWith("#"))
    return `color-mix(in srgb, ${color} ${short(by * 100)}%, transparent)`;
  const long = color.length < 7 ? `#${[...color.slice(1)].map((c) => c + c).join("")}` : color;
  const alpha = long.length === 9 ? Number.parseInt(long.slice(7), 16) : 255;
  return `${long.slice(0, 7)}${Math.round(alpha * by)
    .toString(16)
    .padStart(2, "0")}`;
}

function gradientImage(g: FillGradient, opacity: number | undefined, h: Helpers): string | null {
  const stops = g.stops.flatMap((s) => {
    const c = h.color(s.color);
    return c === null || !finite(s.at) ? [] : [`${faded(c, opacity)} ${s.at}%`];
  });
  if (stops.length < 2) return null;
  const list = stops.join(", ");
  const centre = finite(g.x) || finite(g.y) ? ` at ${g.x ?? 50}% ${g.y ?? 50}%` : "";
  if (g.type === "linear") return `linear-gradient(${g.angle ?? 180}deg, ${list})`;
  if (g.type === "radial") return `radial-gradient(circle${centre}, ${list})`;
  return `conic-gradient(from ${g.angle ?? 0}deg${centre}, ${list})`;
}

interface Image {
  image: string;
  size: string;
  position: string;
  repeat: string;
}

const plain = (image: string): Image => ({
  image,
  size: "auto",
  position: "center",
  repeat: "no-repeat",
});

function patternImages(l: Extract<BackgroundLayer, { type: "pattern" }>, h: Helpers): Image[] {
  const base = h.color(l.color);
  if (base === null || !finite(l.size) || !finite(l.weight)) return [];
  const ink = faded(base, l.opacity);
  const tile = (image: string, size: number): Image => ({
    image,
    size: `${size}px ${size}px`,
    position: "0 0",
    repeat: "repeat",
  });
  const mark = `${ink} ${l.weight}px, transparent ${l.weight}px`;
  switch (l.pattern) {
    case "dots":
      return [
        tile(
          `radial-gradient(circle, ${ink} ${l.weight}px, transparent ${l.weight + 0.5}px)`,
          l.size,
        ),
      ];
    case "grid":
      return [
        tile(`linear-gradient(${mark})`, l.size),
        tile(`linear-gradient(90deg, ${mark})`, l.size),
      ];
    case "checks":
      return [tile(`repeating-conic-gradient(${ink} 0% 25%, transparent 0% 50%)`, l.size * 2)];
    case "lines":
      return [
        plain(
          `repeating-linear-gradient(${l.angle ?? 45}deg, ${ink} 0px ${l.weight}px, transparent ${l.weight}px ${l.size}px)`,
        ),
      ];
    default:
      return [];
  }
}

function layerImages(layer: BackgroundLayer, h: Helpers): Image[] {
  switch (layer.type) {
    case "solid": {
      const c = h.color(layer.color);
      if (c === null) return [];
      const paint = faded(c, layer.opacity);
      return [plain(`linear-gradient(${paint}, ${paint})`)];
    }
    case "gradient": {
      const image = gradientImage(layer.gradient, layer.opacity, h);
      return image ? [plain(image)] : [];
    }
    case "image": {
      const url = h.url(layer.assetId);
      if (url === null) return [];
      return [
        {
          image: `url("${url}")`,
          size: layer.size ?? "cover",
          position: layer.position ?? "center",
          repeat: layer.repeat ? "repeat" : "no-repeat",
        },
      ];
    }
    case "pattern":
      return patternImages(layer, h);
    default:
      return [];
  }
}

export function backgroundDecls(props: StyleProps, h: Helpers): string[] {
  const images = backgroundLayersOf(props).flatMap((layer) => {
    if (layer.hidden) return [];
    const blend = BLEND_MODE_VALUES.find((v) => v === layer.blend) ?? "normal";
    return layerImages(layer, h).map((image) => ({ ...image, blend }));
  });
  // A list replaces the paints of a larger screen size, so an empty one has to say so.
  if (images.length === 0) return props.backgroundLayers ? ["background-image:none"] : [];
  const join = (f: (l: (typeof images)[number]) => string) => images.map(f).join(", ");
  return [
    `background-image:${join((l) => l.image)}`,
    `background-size:${join((l) => l.size)}`,
    `background-position:${join((l) => l.position)}`,
    `background-repeat:${join((l) => l.repeat)}`,
    ...(props.backgroundLayers ? [`background-blend-mode:${join((l) => l.blend)}`] : []),
  ];
}
