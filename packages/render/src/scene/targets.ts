/** Buffers with depth or mipmaps, which the compositor's pool does not make. */
import {
  DepthTexture,
  FloatType,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  WebGLRenderTarget,
} from "three";
import type { Target } from "../gpu/gpu.ts";

export type Kind = "depth" | "mipmaps" | "plain";

interface Entry extends Target {
  used: number;
}

export class Targets {
  private readonly entries = new Map<string, Entry>();
  private frame = 0;

  get bytes() {
    let sum = 0;
    for (const e of this.entries.values()) sum += e.width * e.height * 12;
    return sum;
  }

  /** `slot` names the use, so two uses of one size never share a buffer. */
  get(slot: string, width: number, height: number, kind: Kind): Target {
    const key = `${slot}:${width}x${height}`;
    let entry = this.entries.get(key);
    if (!entry) {
      const depth = kind === "depth" ? new DepthTexture(width, height, FloatType) : null;
      if (depth) depth.minFilter = depth.magFilter = NearestFilter;
      const target = new WebGLRenderTarget(width, height, {
        type: HalfFloatType,
        depthBuffer: depth !== null,
        stencilBuffer: false,
        ...(depth && { depthTexture: depth }),
        generateMipmaps: kind === "mipmaps" || slot === "mirror",
        minFilter:
          kind === "mipmaps" || slot === "mirror" ? LinearMipmapLinearFilter : LinearFilter,
        magFilter: LinearFilter,
      });
      entry = { target, texture: target.texture, width, height, kind: "color", used: 0 };
      this.entries.set(key, entry);
    }
    entry.used = this.frame;
    return entry;
  }

  endFrame() {
    for (const [key, entry] of this.entries) {
      if (this.frame - entry.used < 3) continue;
      entry.target.dispose();
      this.entries.delete(key);
    }
    this.frame++;
  }

  clear() {
    for (const { target } of this.entries.values()) target.dispose();
    this.entries.clear();
  }
}
