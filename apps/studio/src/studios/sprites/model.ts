/** Sprites in the project: the sheet as a picture that knows its frames, or an animation. */
import {
  createComposition,
  createId,
  createLayer,
  type ImageAsset,
  type Operation,
  type SpriteSheet,
} from "@rune/document";
import { type Animation, enlarge, type Frame, type Listed, sameAs } from "@rune/sprites";

export const sheetOf = (
  frames: readonly Listed[],
  animations: readonly Animation[],
): SpriteSheet => ({
  frames: frames.map((f) => ({ ...f, name: f.name.slice(0, 120) || "frame" })),
  animations: animations.slice(0, 500).map((a) => ({ ...a, name: a.name.slice(0, 120) || "all" })),
});

/** A new sheet, or the old one with new pixels: everything that shows it follows. */
export const sheetOps = (made: ImageAsset, sheet: SpriteSheet, old?: ImageAsset): Operation[] =>
  old
    ? [{ type: "asset.replace", params: { asset: { ...made, id: old.id, name: old.name, sheet } } }]
    : [{ type: "asset.add", params: { asset: { ...made, sheet } } }];

/** More layers than this are no longer handy on a timeline. */
export const MAX_LAYERS = 240;

/** Every frame as a layer that is seen for its own time. `store` keeps the pictures. */
export async function animationOps(
  name: string,
  frames: readonly Frame[],
  store: (frame: Frame) => Promise<ImageAsset>,
): Promise<{ ops: Operation[]; compositionId: string }> {
  const wide = Math.max(...frames.map((f) => f.pixels.width));
  const high = Math.max(...frames.map((f) => f.pixels.height));
  // Small sprites are enlarged by whole steps, so that their pixels stay sharp.
  const scale = Math.max(1, Math.floor(Math.min(1024 / Math.max(wide, high), 32)));
  const seconds = (ms: number) => Math.round(ms * 1000) / 1e6;
  const total = frames.reduce((sum, f) => sum + f.duration, 0);
  const comp = createComposition({
    ids: createId,
    name: name.slice(0, 120) || "Sprites",
    width: Math.max(16, wide * scale),
    height: Math.max(16, high * scale),
    duration: Math.max(0.05, seconds(total)),
    background: "transparent",
  });
  const ops: Operation[] = [];
  const twins = sameAs(frames.map((f) => f.pixels));
  const assets = new Map<number, string>();
  let at = 0;
  for (const [i, f] of frames.entries()) {
    const twin = twins[i] as number;
    let assetId = assets.get(twin);
    if (!assetId) {
      const asset = await store({ ...f, pixels: enlarge(f.pixels, scale) });
      ops.push({ type: "asset.add", params: { asset } });
      assetId = asset.id;
      assets.set(twin, assetId);
    }
    const layer = createLayer(comp, "image", {
      name: f.name.slice(0, 120) || "frame",
      start: seconds(at),
      end: seconds(at + f.duration),
      props: { assetId },
    });
    at += f.duration;
    comp.layers[layer.id] = layer;
    comp.layerOrder.push(layer.id);
  }
  ops.push({ type: "composition.add", params: { composition: comp } });
  return { ops, compositionId: comp.id };
}
