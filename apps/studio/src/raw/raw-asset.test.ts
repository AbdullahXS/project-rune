import {
  createDocument,
  type ImageAsset,
  type RawSettings,
  RawSettingsSchema,
} from "@rune/document";
import { HUES, NEUTRAL, type Settings, tidy } from "@rune/raw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { documentBlobs, documentMedia } from "../features/rune-file.ts";

vi.mock("../editor/picture/develop.ts", () => ({
  develop: vi.fn(async () => ({ blob: new Blob(["again"]), width: 5, height: 4 })),
  keep: vi.fn(async () => storage("d")),
  maskOf: () => undefined,
}));
const { developedOps, isRawAsset } = await import("./raw-asset.ts");

const storage = (c: string) => ({
  key: `local/${c.repeat(64)}`,
  mime: "image/jpeg" as const,
  bytes: 10,
  width: 60,
  height: 40,
  sha256: c.repeat(64),
});
const raw = {
  key: `local/${"b".repeat(64)}`,
  mime: "image/x-raw" as const,
  bytes: 30_000_000,
  sha256: "b".repeat(64),
  camera: "Test",
  settings: NEUTRAL as RawSettings,
  size: "half" as const,
};
const photo: ImageAsset = {
  id: "a_photo00001",
  kind: "image",
  name: "Photo",
  origin: "upload",
  storage: storage("a"),
  raw,
};
let doc: ReturnType<typeof createDocument>;
beforeEach(() => {
  doc = structuredClone(createDocument({ name: "Test" }));
  doc.assets[photo.id] = structuredClone(photo);
});

describe("RAW photos in a project", () => {
  it("stores every setting there is, at its limits", () => {
    const all: Settings = {
      ...NEUTRAL,
      exposure: 5,
      kelvin: 25000,
      tint: -150,
      curve: [
        [0, 0.1],
        [1, 1],
      ],
      hues: Object.fromEntries(HUES.map((h) => [h, { hue: -100, saturation: 100, light: 7 }])),
      noise: 0,
      colourNoise: 100,
    };
    expect(RawSettingsSchema.parse(tidy(all))).toEqual(tidy(all));
    expect(RawSettingsSchema.parse(tidy(NEUTRAL))).toEqual(tidy(NEUTRAL));
  });
  it("travels in project files as something large", () => {
    expect(documentBlobs(doc).get(raw.sha256)).toBe("image/x-raw");
    expect(documentMedia(doc).get(raw.sha256)).toBe(raw.bytes);
  });
  it("puts a new development in place, and redoes corrected copies", async () => {
    const copy: ImageAsset = {
      id: "a_copy000001",
      kind: "image",
      name: "Photo",
      origin: "upload",
      storage: storage("c"),
      edit: { source: photo.id, adjust: { exposure: 0.5 } },
    };
    doc.assets[copy.id] = copy;
    const settings = { ...NEUTRAL, exposure: 1 };
    const ops = await developedOps(doc, photo.id, storage("e"), settings, "full");
    expect(ops.map((o) => o.type)).toEqual(["asset.replace", "asset.replace"]);
    const [main, other] = ops.map((o) => (o.params as { asset: ImageAsset }).asset);
    expect(main?.raw).toMatchObject({
      sha256: raw.sha256,
      size: "full",
      settings: { exposure: 1 },
    });
    expect(main?.storage.sha256).toBe("e".repeat(64));
    expect(other).toMatchObject({ id: copy.id, edit: copy.edit, storage: storage("d") });
  });
  it("keeps painted layers by adding a second picture", async () => {
    Object.assign(doc.assets[photo.id] as object, { layers: { key: "x" } });
    const ops = await developedOps(doc, photo.id, storage("e"), NEUTRAL, "half");
    expect(ops.map((o) => o.type)).toEqual(["asset.add"]);
    const { asset } = ops[0]!.params as { asset: ImageAsset };
    expect(asset.id).not.toBe(photo.id);
    expect("layers" in asset).toBe(false);
    expect(isRawAsset(asset)).toBe(true);
  });
});
