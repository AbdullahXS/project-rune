import {
  type Asset,
  createId,
  LOOK_MIME,
  type LookAsset,
  MAX_LOOK_BYTES,
  type Operation,
} from "@rune/document";
import { cube, grader, LOOKS, type Look } from "@rune/generate";
import { getPlatform } from "../../platform/index.ts";
import { StorageFullError } from "../../platform/types.ts";
import { setOp } from "../edits.ts";
import { loadEngine } from "../engine.ts";
import type { Session } from "../session.ts";

export { LOOKS, type Look };

/** Keeps a .cube file on this device and gives its asset. */
async function store(text: string, name: string, origin: LookAsset["origin"]): Promise<LookAsset> {
  const bytes = new TextEncoder().encode(text);
  const { sha256 } = await getPlatform().blobs.put(bytes, LOOK_MIME);
  return {
    id: createId("a"),
    kind: "look",
    name: name.slice(0, 120) || "Look",
    storage: { key: `local/${sha256}`, mime: LOOK_MIME, bytes: bytes.length, sha256 },
    origin,
  };
}

/** Uses a look in one effect of a layer, adding its file to the project when it is new there. */
function use(s: Session, layerId: string, path: string, asset: LookAsset): string | null {
  const { assets } = s.editor.getState().doc;
  const same = Object.values(assets).find(
    (a) => a.kind === "look" && a.storage.sha256 === asset.storage.sha256,
  );
  const ops: Operation[] = same ? [] : [{ type: "asset.add", params: { asset } }];
  return s.run([...ops, setOp(s.comp(), layerId, path, (same ?? asset).id)], `Look: ${asset.name}`);
}

export const pickAsset = (s: Session, layerId: string, path: string, asset: LookAsset) =>
  use(s, layerId, path, asset);

export async function pickLook(s: Session, layerId: string, path: string, look: Look) {
  try {
    return use(s, layerId, path, await store(cube(look), look.name, "library"));
  } catch (error) {
    if (error instanceof StorageFullError) return error.message;
    throw error;
  }
}

export async function openLook(s: Session, layerId: string, path: string, file: File) {
  if (file.size > MAX_LOOK_BYTES) return "The look is larger than 16 MB";
  const text = await file.text();
  const { LookError, readCube } = await loadEngine();
  try {
    readCube(text);
    return use(s, layerId, path, await store(text, file.name.replace(/\.cube$/i, ""), "upload"));
  } catch (error) {
    if (error instanceof LookError || error instanceof StorageFullError) return error.message;
    throw error;
  }
}

export async function saveLook(asset: LookAsset): Promise<void> {
  const blob = await getPlatform().blobs.getFile(asset.storage.sha256);
  if (!blob) return;
  const name = `${asset.name.replace(/[\\/:*?"<>|]/g, "-")}.cube`;
  await getPlatform().files.save(new Blob([blob], { type: "text/plain" }), name);
}

export const looksOf = (assets: Record<string, Asset>) =>
  Object.values(assets).filter((a): a is LookAsset => a.kind === "look");

/** Skin, sky, leaves and a grey ramp through the look, as a strip. */
const SAMPLES = ["#1b1d24", "#6b4a3a", "#d9a06b", "#6fa8dc", "#4c7a3d", "#ededed"];
export function swatch(look: Look): string {
  const grade = grader(look.grade);
  const stops = SAMPLES.map((hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [
      number,
      number,
      number,
    ];
    return `rgb(${grade(r, g, b)
      .map((v) => Math.round(v * 255))
      .join(" ")})`;
  });
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}
