/** A mock-up as an ordinary composition with a 3D scene, so that everything in it can be changed. */
import {
  type Composition,
  createComposition,
  createId,
  type IdFactory,
  type Operation,
} from "@rune/document";
import { Kit, type MeshStore, type Mockup } from "./kit.ts";

/** Four to three, large enough to print on a postcard; the camera takes six seconds for its way. */
export const MOCKUP_VIEW = { width: 1920, height: 1440, fps: 30, duration: 6 } as const;

export function buildMockup(
  what: Mockup,
  /** The picture asset of each face. */
  pictures: Readonly<Record<string, string>>,
  store: MeshStore,
  options: { ids?: IdFactory; name?: string } = {},
): { composition: Composition; ops: Operation[] } {
  const ids = options.ids ?? createId;
  const composition = createComposition({ ...MOCKUP_VIEW, name: options.name ?? what.name, ids });
  const dark = what.id === "bus-stop";
  const kit = new Kit(MOCKUP_VIEW, ids, pictures, store, {
    name: what.name,
    environment: {
      source: { kind: "studio", preset: dark ? "rim" : "soft" },
      intensity: { v: dark ? 0.32 : what.id === "desktop" ? 0.3 : 0.55 },
      rotation: { v: 20 },
    },
  });
  what.build(kit);
  const { layer, ops } = kit.layer(composition, what.name);
  composition.layers = { [layer.id]: layer };
  composition.layerOrder = [layer.id];
  return { composition, ops: [...ops, { type: "composition.add", params: { composition } }] };
}
