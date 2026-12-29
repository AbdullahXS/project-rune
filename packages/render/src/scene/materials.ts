/** Frame materials as three materials with Rune's lighting, one per distinct look. */
import type { FrameMaterial, Rgba } from "@rune/motion";
import {
  Color,
  DataTexture,
  DoubleSide,
  FrontSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Material,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type ShaderMaterial,
  SRGBColorSpace,
  type Texture,
} from "three";
import { patchFragment } from "./shader.ts";
import { depthMaterial, type SharedUniforms } from "./shadows.ts";
import type { Wash } from "./solids/wash.ts";

export type Surface = "opaque" | "glass" | "blend";

export interface Look {
  material: Material;
  depth: ShaderMaterial;
  surface: Surface;
  /** What a path tracer needs to know of see-through materials, which three is not told. */
  glass?: { transmission: number; ior: number; coverage: number };
  /** The picture on it lets the material's own colour through where it is see-through. */
  label?: boolean;
}

export type LoadedMaps = Partial<
  Record<keyof FrameMaterial["maps"], { key: string; texture: Texture }>
>;

interface Entry extends Look {
  used: number;
}

/** Glass shadows are light: most of what reaches it goes through. */
const GLASS_SHADOW = 0.85;

export class Materials {
  private readonly entries = new Map<string, Entry>();
  private readonly washes = new Map<string, { texture: Texture; used: number }>();
  private frame = 0;

  private readonly shared: SharedUniforms;

  constructor(shared: SharedUniforms) {
    this.shared = shared;
  }

  private kept(key: string, make: () => Look): Look {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { ...make(), used: this.frame };
      this.entries.set(key, entry);
    }
    entry.used = this.frame;
    return entry;
  }

  /** The changing colours of a drawing as a texture. */
  wash(wash: Wash): { key: string; texture: Texture } {
    let kept = this.washes.get(wash.key);
    if (!kept) {
      const { width, height, data, u, v } = wash;
      const texture = new DataTexture(data, width, height);
      texture.colorSpace = SRGBColorSpace;
      texture.magFilter = LinearFilter;
      texture.minFilter = LinearMipmapLinearFilter;
      texture.generateMipmaps = true;
      texture.matrixAutoUpdate = false;
      texture.matrix.set(...u, ...v, 0, 0, 1);
      texture.needsUpdate = true;
      kept = { texture, used: this.frame };
      this.washes.set(wash.key, kept);
    }
    kept.used = this.frame;
    return { key: wash.key, texture: kept.texture };
  }

  /** A material of the scene. `color` replaces its own; `opacity` multiplies it. */
  scene(
    source: FrameMaterial,
    maps: LoadedMaps,
    set: { color: Rgba | undefined; opacity: number; bothSides: boolean },
  ): Look {
    const color = set.color ?? source.color;
    const opacity = Math.min(1, Math.max(0, source.opacity * set.opacity * color[3]));
    const values = [
      color.slice(0, 3),
      source.metalness,
      source.roughness,
      source.clearcoat,
      source.clearcoatRoughness,
      source.transmission,
      source.ior,
      source.thickness,
      source.emissive,
      source.emissiveIntensity,
      opacity,
      set.bothSides,
      Object.entries(maps).map(([name, map]) => `${name}=${map.key}`),
    ];
    return this.kept(JSON.stringify(values), () => {
      const glass = source.transmission > 0 && source.metalness < 1;
      const blend = !glass && (opacity < 0.999 || Boolean(maps.opacity));
      const material = new MeshPhysicalMaterial({
        color: new Color().setRGB(color[0], color[1], color[2], SRGBColorSpace),
        metalness: source.metalness,
        roughness: source.roughness,
        clearcoat: source.clearcoat,
        clearcoatRoughness: source.clearcoatRoughness,
        ior: source.ior,
        emissive: new Color().setRGB(
          source.emissive[0],
          source.emissive[1],
          source.emissive[2],
          SRGBColorSpace,
        ),
        emissiveIntensity: source.emissiveIntensity * source.emissive[3],
        map: maps.color?.texture ?? null,
        normalMap: maps.normal?.texture ?? null,
        roughnessMap: maps.roughness?.texture ?? null,
        metalnessMap: maps.metalness?.texture ?? null,
        emissiveMap: maps.emissive?.texture ?? null,
        alphaMap: maps.opacity?.texture ?? null,
        transparent: blend,
        opacity: blend ? opacity : 1,
        side: set.bothSides ? DoubleSide : FrontSide,
      });
      const own = glass
        ? {
            uTransmission: { value: source.transmission },
            uIor: { value: source.ior },
            uThickness: { value: source.thickness },
            uCoverage: { value: opacity },
          }
        : {};
      this.light(material, { glass, label: Boolean(maps.color) }, own);
      const coverage = opacity * (glass ? 1 - GLASS_SHADOW * source.transmission : 1);
      return {
        material,
        depth: depthMaterial(this.shared, coverage, maps.opacity?.texture ?? null),
        surface: glass ? "glass" : blend ? "blend" : "opaque",
        ...(glass && {
          glass: { transmission: source.transmission, ior: source.ior, coverage: opacity },
        }),
        label: Boolean(maps.color),
      };
    });
  }

  /** A model's own material: a copy that is lit like the rest. */
  own(source: Material, opacity: number): Look {
    return this.kept(`own|${source.uuid}|${source.version}|${opacity}`, () => {
      const material = source.clone();
      material.opacity *= opacity;
      if (opacity < 0.999) material.transparent = true;
      let glass: Look["glass"];
      let uniforms = {};
      if (material instanceof MeshPhysicalMaterial && material.transmission > 0) {
        const { transmission, ior, opacity: coverage } = material;
        glass = { transmission, ior, coverage };
        uniforms = {
          uTransmission: { value: material.transmission },
          uIor: { value: material.ior },
          uThickness: { value: material.thickness },
          uCoverage: { value: material.opacity },
        };
        // three would draw an extra pass of its own for this.
        material.transmission = 0;
        material.transparent = false;
      }
      if (material instanceof MeshStandardMaterial) {
        this.light(material, { glass: glass !== undefined, label: false }, uniforms);
      }
      const surface = glass ? "glass" : material.transparent ? "blend" : "opaque";
      const coverage = glass ? 1 - GLASS_SHADOW : material.transparent ? material.opacity : 1;
      const depth = depthMaterial(this.shared, coverage, null);
      return { material, depth, surface, ...(glass && { glass }) };
    });
  }

  private light(
    material: MeshStandardMaterial,
    options: { glass: boolean; label: boolean },
    own: object,
  ) {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.shared, own);
      shader.fragmentShader = patchFragment(shader.fragmentShader, options);
    };
    material.customProgramCacheKey = () => `rune:${options.glass}:${options.label}`;
  }

  endFrame() {
    for (const [key, entry] of this.entries) {
      if (this.frame - entry.used < 3) continue;
      entry.material.dispose();
      entry.depth.dispose();
      this.entries.delete(key);
    }
    for (const [key, { texture, used }] of this.washes) {
      if (this.frame - used < 3) continue;
      texture.dispose();
      this.washes.delete(key);
    }
    this.frame++;
  }

  clear() {
    for (const { material, depth } of this.entries.values()) {
      material.dispose();
      depth.dispose();
    }
    this.entries.clear();
    for (const { texture } of this.washes.values()) texture.dispose();
    this.washes.clear();
  }
}
