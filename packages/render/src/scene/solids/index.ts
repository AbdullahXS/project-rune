import type { RuneDocument, Scene, SceneObjectOf } from "@rune/document";
import { solidsReady } from "@rune/mesh";
import { type FrameShape3D, type Matrix4, multiply4, placeMatrix, type Rgba } from "@rune/motion";
import type { BufferGeometry } from "three";
import type { FontFile, RenderAssets } from "../../types.ts";
import type { PieceSurface, SolidMaker, SolidPiece } from "../solids.ts";
import { type ExtrudeOptions, extrude } from "./extrude.ts";
import { type Face, facesFor, type Lettering, letter, placeUnits, unitArea } from "./letters.ts";
import { type LogoPart, logoParts, unitOf } from "./logo.ts";
import { type Body, bodyOf, MeshFiles, modified, type Shown, show } from "./meshes.ts";
import { disposeModel, type Model, openModel } from "./model.ts";
import type { Ring } from "./outline.ts";
import { plane, primitive } from "./primitives.ts";

type Shape<T extends FrameShape3D["type"]> = Extract<FrameShape3D, { type: T }>;
const HERE: Matrix4 = placeMatrix([0, 0, 0], [0, 0, 0], [1, 1, 1]);

const ids = new WeakMap<object, number>();
let lastId = 0;
/** A number for an object that is replaced, never changed, as everything in a document is. */
function idOf(object: object): number {
  let id = ids.get(object);
  if (id === undefined) {
    id = ++lastId;
    ids.set(object, id);
  }
  return id;
}

/** Something made from its settings, kept while it is used and as long as there is room. */
class Kept<T> {
  private readonly items = new Map<string, { value: T; bytes: number; used: number }>();
  private bytes = 0;
  private frame = 0;
  private readonly budget: number;
  private readonly weigh: (value: T) => number;
  private readonly free: (value: T) => void;
  constructor(budget: number, weigh: (value: T) => number, free: (value: T) => void = () => {}) {
    this.budget = budget;
    this.weigh = weigh;
    this.free = free;
  }
  get(key: string, make: () => T): T {
    let item = this.items.get(key);
    if (item) this.items.delete(key);
    else {
      const value = make();
      item = { value, bytes: this.weigh(value), used: 0 };
      this.bytes += item.bytes;
    }
    item.used = this.frame;
    this.items.set(key, item);
    return item.value;
  }
  endFrame() {
    for (const [key, item] of this.items) {
      if (this.bytes <= this.budget) break;
      if (item.used === this.frame) continue;
      this.drop(key, item);
    }
    this.frame++;
  }
  clear() {
    for (const [key, item] of this.items) this.drop(key, item);
  }
  private drop(key: string, item: { value: T; bytes: number }) {
    this.free(item.value);
    this.bytes -= item.bytes;
    this.items.delete(key);
  }
}

const weighGeometry = (g: BufferGeometry) =>
  Object.values(g.attributes).reduce((sum, a) => sum + a.array.byteLength, 0) +
  (g.getIndex()?.array.byteLength ?? 0);

const weighBody = (body: Body | null) => (body ? body.mesh.cornerCount * 24 : 1);

/** WebAssembly, so loaded only for scenes that join or cut bodies: not every host allows it. */
const loadKernel = async () => (await import("@rune/mesh/wasm")).loadSolidsInPage();

/** Letters, logos, basic bodies and models as triangles, made when drawing and never stored. */
export class Solids implements SolidMaker {
  private doc: RuneDocument | null = null;
  private readonly fonts = new Map<string, Map<string, FontFile>>();
  private readonly models = new Map<string, Model>();
  private readonly geometries = new Kept<BufferGeometry>(256 * 2 ** 20, weighGeometry, (g) =>
    g.dispose(),
  );
  private readonly faces = new Kept<Face[]>(100, () => 1);
  private readonly letterings = new Kept<Lettering>(500, () => 1);
  private readonly logos = new Kept<LogoPart[]>(50, () => 1);

  private readonly files = new MeshFiles();
  private readonly bodies = new Kept<Body | null>(128 * 2 ** 20, weighBody);
  private readonly shown = new Kept<Shown | null>(
    256 * 2 ** 20,
    (s) => (s ? weighGeometry(s.geometry) : 1),
    (s) => s?.geometry.dispose(),
  );

  setDocument(doc: RuneDocument): void {
    this.doc = doc;
  }

  private fontKey(font: string, weight: number, italic: boolean): string {
    const token = this.doc?.dna.font[font];
    return JSON.stringify([font, token?.family, token?.assetId, weight, italic]);
  }

  async prepare(doc: RuneDocument, scenes: Scene[], assets: RenderAssets): Promise<string[]> {
    this.doc = doc;
    const missing = new Set<string>();
    const texts = new Map<string, { of: SceneObjectOf<"text">; text: string }>();
    const models = new Set<string>();
    for (const o of scenes.flatMap((s) => Object.values(s.objects))) {
      if (o.type === "model") models.add(o.assetId);
      if (o.type === "vector" && doc.assets[o.assetId]?.kind !== "vector") missing.add(o.assetId);
      if (o.type !== "text") continue;
      const key = this.fontKey(o.font.token.slice("font.".length), o.weight, o.italic ?? false);
      texts.set(key, { of: o, text: (texts.get(key)?.text ?? "") + o.text });
    }
    const solids = scenes.flatMap((s) => Object.values(s.objects));
    const needsKernel = solids.some(
      (o) => "modifiers" in o && o.modifiers?.some((m) => m.kind === "boolean" && !m.off),
    );
    const wanted = new Set(
      Object.values(doc.assets).flatMap((a) => (a.kind === "model" ? [a.storage.sha256] : [])),
    );
    for (const [hash, model] of this.models) {
      if (wanted.has(hash)) continue;
      disposeModel(model);
      this.models.delete(hash);
    }
    // Without it the modifier says that it cannot work here.
    const kernel = needsKernel && !solidsReady() ? loadKernel() : null;
    await Promise.all([
      kernel?.then(
        () => {
          this.shown.clear();
          this.bodies.clear();
        },
        () => {},
      ),
      this.files.prepare(doc, scenes, assets).then((names) => {
        for (const name of names) missing.add(name);
      }),
      ...[...texts].map(async ([key, { of, text }]) => {
        const font = of.font.token.slice("font.".length);
        const { weight, italic = false } = of;
        const family = doc.dna.font[font]?.family ?? font;
        const files = await assets.fontFiles?.(font, { weight, italic, text }).catch(() => []);
        const known = this.fonts.get(key) ?? new Map<string, FontFile>();
        for (const file of files ?? []) known.set(file.id, file);
        this.fonts.set(key, known);
        try {
          const faces = this.facesOf(font, weight, italic);
          const gaps = faces.length ? letter(text, faces, false).missing : [];
          if (!faces.length) missing.add(family);
          else if (gaps.length) missing.add(`${family} (${gaps.slice(0, 10).join(" ")})`);
        } catch {
          this.fonts.delete(key);
          missing.add(family);
        }
      }),
      ...[...models].map(async (id) => {
        const asset = doc.assets[id];
        if (asset?.kind !== "model") {
          missing.add(id);
          return;
        }
        if (this.models.has(asset.storage.sha256)) return;
        try {
          const blob = await assets.file?.(id);
          if (!blob) throw new Error("not on this device");
          const model = await openModel(new Uint8Array(await blob.arrayBuffer()));
          this.models.set(asset.storage.sha256, model);
        } catch {
          missing.add(asset.name);
        }
      }),
    ]);
    return [...missing];
  }

  private facesOf(font: string, weight: number, italic: boolean): Face[] {
    const files = [...(this.fonts.get(this.fontKey(font, weight, italic))?.values() ?? [])];
    if (!files.length) return [];
    const key = JSON.stringify([files.map((f) => f.id), weight, italic]);
    return this.faces.get(key, () => facesFor(files, weight, italic));
  }

  pieces(shape: FrameShape3D, copies = 1): SolidPiece[] {
    switch (shape.type) {
      case "text":
        return this.text(shape);
      case "vector":
        return this.logo(shape);
      case "shape":
        return this.basic(
          `${shape.shape}|${shape.size}|${shape.radius}|${copies > 2000 ? 2 : copies > 100 ? 1 : 0}`,
          () => primitive(shape, copies),
          shape.material,
        );
      case "plane":
        return this.basic(`plane|${shape.size}`, () => plane(...shape.size), shape.material);
      case "model":
        return this.model(shape);
      case "mesh":
      case "modified": {
        const shown = this.solidMesh(shape);
        return shown ? [{ ...shown, matrix: HERE }] : [];
      }
    }
  }

  body(shape: FrameShape3D): Body | null {
    if (shape.type === "mesh") {
      const asset = this.doc?.assets[shape.assetId];
      const mesh = asset?.kind === "mesh" ? this.files.get(asset.storage.sha256) : undefined;
      if (!mesh) return null;
      const surfaces = shape.materials.map(
        (material): PieceSurface => ({ type: "scene", material }),
      );
      return { mesh, surfaces, opacity: 1, edgeAngle: shape.edgeAngle };
    }
    return this.bodies.get(this.key(shape), () => {
      if (shape.type !== "modified") return bodyOf(this.pieces(shape));
      const base = this.body(shape.base);
      return base && modified(base, shape.steps, (other) => this.body(other)).body;
    });
  }

  problems(shape: FrameShape3D): ReadonlyMap<number, string> {
    return (shape.type === "modified" && this.solidMesh(shape)?.problems) || new Map();
  }

  private solidMesh(shape: Shape<"mesh" | "modified">): Shown | null {
    return this.shown.get(this.key(shape), () => {
      const base = this.body(shape.type === "modified" ? shape.base : shape);
      if (!base) return null;
      if (shape.type === "mesh") return show(base);
      const { body, problems } = modified(base, shape.steps, (other) => this.body(other));
      return show(body, problems);
    });
  }

  /** Everything the look of a shape depends on, what it takes from the document included. */
  private key(shape: FrameShape3D): string {
    const from: unknown[] = [];
    const visit = (s: FrameShape3D) => {
      const asset = "assetId" in s ? this.doc?.assets[s.assetId] : undefined;
      if (s.type === "mesh") from.push(asset?.kind === "mesh" && asset.storage.sha256);
      if (s.type === "mesh" && asset?.kind === "mesh")
        from.push(!!this.files.get(asset.storage.sha256));
      if (s.type === "vector" && asset) from.push(idOf(asset), idOf(this.doc!.dna.color));
      if (s.type === "model" && asset?.kind === "model") {
        from.push(asset.storage.sha256, this.models.has(asset.storage.sha256));
      }
      if (s.type === "text") {
        const key = this.fontKey(s.font, s.weight, s.italic);
        from.push(key, [...(this.fonts.get(key)?.keys() ?? [])]);
      }
      if (s.type !== "modified") return;
      visit(s.base);
      for (const step of s.steps)
        if (step.kind === "boolean" && step.other) visit(step.other.shape);
    };
    visit(shape);
    return JSON.stringify([shape, from]);
  }

  private basic(key: string, make: () => BufferGeometry, material: string): SolidPiece[] {
    const geometry = this.geometries.get(key, make);
    return [{ geometry, surfaces: [{ type: "scene", material }], matrix: HERE, opacity: 1 }];
  }

  private solid(key: string, area: () => Ring[], options: ExtrudeOptions): BufferGeometry {
    const { depth, bevel, unit, flat = "" } = options;
    const cut = bevel ? `${bevel.size},${bevel.profile},${bevel.segments}` : "";
    return this.geometries.get(`${key}|${depth}|${cut}|${unit}|${flat}`, () =>
      extrude(area(), options),
    );
  }

  private text(shape: Shape<"text">): SolidPiece[] {
    const faces = this.facesOf(shape.font, shape.weight, shape.italic);
    if (!faces.length || !shape.text.trim() || !(shape.size > 0)) return [];
    const spaced = shape.tracking !== 0;
    const key = JSON.stringify([shape.text, faces.map((f) => [f.id, f.slant]), spaced]);
    const lettering = this.letterings.get(key, () => letter(shape.text, faces, spaced));
    const surfaces = surfacesOf(shape.materials);
    return placeUnits(shape, lettering).flatMap(({ unit, matrix, opacity }) => {
      if (opacity <= 0) return [];
      const glyphs = unit.glyphs.map((g) => `${g.glyph.id},${g.x},${g.y}`).join(";");
      const geometry = this.solid(
        `t|${unit.face.id}|${unit.face.slant}|${glyphs}|${shape.size}`,
        () => unitArea(unit, shape.size),
        { ...shape, unit: shape.size },
      );
      return geometry.groups.length ? [{ geometry, surfaces, matrix, opacity }] : [];
    });
  }

  private logo(shape: Shape<"vector">): SolidPiece[] {
    const asset = this.doc?.assets[shape.assetId];
    if (!this.doc || asset?.kind !== "vector") return [];
    const { doc } = this;
    const colored = shape.frontColor === "drawing";

    // Both are replaced when anything in them changes, brand colours included.
    const drawing = `${idOf(asset)}|${colored ? idOf(doc.dna.color) : ""}`;
    const parts = this.logos.get(drawing, () => logoParts(doc, asset, colored));
    const unit = unitOf(asset);
    const { front, side, bevel } = shape.materials;
    const flat = side === front || bevel === front ? "all" : "ends";
    return parts.map(({ color, area, wash }, i) => ({
      geometry: this.solid(`v|${drawing}|${i}`, () => area, {
        ...shape,
        unit,
        ...(wash && { flat }),
      }),
      surfaces: surfacesOf(shape.materials, colored ? { color, ...(wash && { wash }) } : {}),
      matrix: HERE,
      opacity: 1,
    }));
  }

  private model(shape: Shape<"model">): SolidPiece[] {
    const asset = this.doc?.assets[shape.assetId];
    const model = asset?.kind === "model" ? this.models.get(asset.storage.sha256) : undefined;
    const fit = placeMatrix([0, 0, 0], [0, 0, 0], [shape.fit, shape.fit, shape.fit]);
    return (model?.parts ?? []).map((part) => {
      const material = shape.parts[part.name];
      return {
        geometry: part.geometry,
        surfaces: [
          material
            ? { type: "scene", material }
            : { type: "own", material: part.material, textures: part.textures },
        ],
        matrix: multiply4(fit, part.matrix),
        opacity: 1,
      };
    });
  }

  reset(): void {
    this.geometries.clear();
    this.shown.clear();
  }

  endFrame(): void {
    this.shown.endFrame();
    this.bodies.endFrame();
    for (const kept of [this.geometries, this.faces, this.letterings, this.logos]) kept.endFrame();
  }

  dispose(): void {
    this.geometries.clear();
    this.shown.clear();
    this.bodies.clear();
    this.files.clear();
    for (const model of this.models.values()) disposeModel(model);
    this.models.clear();
    this.fonts.clear();
  }
}

/** Sides without a finish of their own take the front's colour as well. */
function surfacesOf(
  { front, side, bevel }: { front: string; side: string; bevel: string },
  drawing: Pick<Extract<PieceSurface, { type: "scene" }>, "color" | "wash"> = {},
): PieceSurface[] {
  return [front, side, bevel].map((material) => ({
    type: "scene",
    material,
    ...(material === front && drawing),
  }));
}
