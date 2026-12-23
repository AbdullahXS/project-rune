import {
  compositionContents,
  type RuneDocument,
  sceneAssets,
  type VectorAsset,
} from "@rune/document";
import { vectorToSvg } from "@rune/graphics";
import type { RenderAssets } from "../types.ts";

export interface Face {
  family: string;
  missing?: string;
}

const faceKey = (doc: RuneDocument, font: string, weight: number, italic: boolean) =>
  `${doc.dna.font[font]?.family ?? font}|${font}|${weight}|${italic}`;

/** Everything `prepare` loads: decoded pictures, drawings and fonts. */
export class AssetStore {
  private readonly pictures = new Map<string, ImageBitmap>();
  private readonly drawings = new Map<string, HTMLImageElement>();
  private readonly faces = new Map<string, Face>();
  /** The last drawing loaded per asset, shown until a changed one is prepared. */
  private readonly latest = new Map<string, string>();
  private svgCache = new WeakMap<VectorAsset, { colors: unknown; svg: string }>();
  /** Grows with every picture or font loaded, for caches of what was drawn with them. */
  version = 0;

  private readonly host: RenderAssets;

  constructor(host: RenderAssets) {
    this.host = host;
  }

  face(doc: RuneDocument, font: string, weight: number, italic: boolean): Face | undefined {
    return this.faces.get(faceKey(doc, font, weight, italic));
  }

  private pictureKey(doc: RuneDocument, assetId: string): string {
    const asset = doc.assets[assetId];
    return asset?.kind === "image" ? `${assetId}:${asset.storage.sha256}` : assetId;
  }

  picture(doc: RuneDocument, assetId: string): { key: string; image: ImageBitmap } | null {
    const key = this.pictureKey(doc, assetId);
    const image = this.pictures.get(key);
    return image ? { key, image } : null;
  }

  private svg(doc: RuneDocument, asset: VectorAsset): string {
    let entry = this.svgCache.get(asset);
    if (!entry || entry.colors !== doc.dna.color) {
      const svg = vectorToSvg(asset, {
        standalone: true,
        resolveColor: (path) => doc.dna.color[path.slice("color.".length)]?.value,
      });
      entry = { colors: doc.dna.color, svg };
      this.svgCache.set(asset, entry);
    }
    return entry.svg;
  }

  drawing(doc: RuneDocument, assetId: string): { key: string; image: HTMLImageElement } | null {
    const asset = doc.assets[assetId];
    if (asset?.kind !== "vector") return null;
    let svg = this.svg(doc, asset);
    if (!this.drawings.has(svg)) svg = this.latest.get(assetId) ?? svg;
    const image = this.drawings.get(svg);
    return image ? { key: svg, image } : null;
  }

  async prepare(doc: RuneDocument, compositionId: string): Promise<{ missing: string[] }> {
    const images = new Set<string>();
    const faces = new Map<
      string,
      { font: string; weight: number; italic: boolean; text: string }
    >();
    const { compositions, scenes } = compositionContents(doc, compositionId);
    for (const id of scenes) {
      // Pictures on surfaces; logos and models are the solid maker's to load.
      const scene = doc.scenes?.[id];
      if (!scene) continue;
      const surfaces = sceneAssets({ ...scene, objects: {} });
      for (const assetId of surfaces) {
        const kind = doc.assets[assetId]?.kind;
        if (kind !== "environment") images.add(assetId);
      }
    }
    for (const id of compositions) {
      for (const layer of Object.values(doc.compositions?.[id]?.layers ?? {})) {
        if (layer.type === "image" || layer.type === "vector") images.add(layer.props.assetId);
        if (layer.type === "particles" && layer.props.look.kind === "asset") {
          for (const assetId of layer.props.look.assetIds) images.add(assetId);
        }
        if (layer.type === "text") {
          const font = layer.props.font.token.slice("font.".length);
          const { weight, italic = false, text } = layer.props;
          const key = faceKey(doc, font, weight, italic);
          const face = faces.get(key);
          if (face) face.text += text;
          else faces.set(key, { font, weight, italic, text });
        }
      }
    }
    const missing = new Set<string>();
    await Promise.all([
      ...[...faces].map(async ([key, { font, weight, italic, text }]) => {
        try {
          const face = await this.host.font(font, { weight, italic, text });
          if (this.faces.get(key)?.family !== face.family) this.version++;
          this.faces.set(key, face);
          if (face.missing) missing.add(face.missing);
        } catch {
          missing.add(doc.dna.font[font]?.family ?? font);
          this.faces.set(key, { family: doc.dna.font[font]?.fallback ?? "sans-serif" });
        }
      }),
      ...[...images].map(async (assetId) => {
        const asset = doc.assets[assetId];
        try {
          if (asset?.kind === "vector") {
            const svg = this.svg(doc, asset);
            if (!this.drawings.has(svg)) {
              this.drawings.set(svg, await decodeSvg(svg));
              this.version++;
            }
            this.latest.set(assetId, svg);
          } else if (asset?.kind === "image") {
            const key = this.pictureKey(doc, assetId);
            if (this.pictures.has(key)) return;
            const blob = await this.host.image(assetId);
            if (blob) {
              this.pictures.set(key, await createImageBitmap(blob));
              this.version++;
            } else missing.add(asset.name);
          } else missing.add(assetId);
        } catch {
          missing.add(asset?.name ?? assetId);
        }
      }),
    ]);
    return { missing: [...missing] };
  }

  dispose() {
    for (const bitmap of this.pictures.values()) bitmap.close();
    this.pictures.clear();
    this.drawings.clear();
    this.faces.clear();
    this.latest.clear();
  }
}

async function decodeSvg(svg: string): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}
