import type { Asset } from "@rune/document";
import { expect, it } from "vitest";
import { ASSET_DRAG, carriesAssets, carryAssets, readCarried } from "./drag.ts";

function transfer(): DataTransfer {
  const held = new Map<string, string>();
  return {
    effectAllowed: "none",
    get types() {
      return [...held.keys()];
    },
    setData: (type: string, text: string) => void held.set(type, text),
    getData: (type: string) => held.get(type) ?? "",
  } as unknown as DataTransfer;
}
const sha256 = "a".repeat(64);
const picture = {
  id: "a_photo0001",
  kind: "image",
  name: "Harbour",
  storage: { key: `local/${sha256}`, mime: "image/png", bytes: 9, width: 4, height: 3, sha256 },
  origin: "upload",
} as Asset;

it("carries whole assets and says so while they are on the way", () => {
  const data = transfer();
  expect(carriesAssets(data)).toBe(false);
  carryAssets(data, { docId: "d_1", assets: [picture] });
  expect(carriesAssets(data)).toBe(true);
  expect(readCarried(data)).toEqual({ docId: "d_1", assets: [picture] });
});

it("takes nothing that is not an asset", () => {
  const data = transfer();
  expect(readCarried(data)).toBeNull();
  expect(readCarried(null)).toBeNull();
  for (const text of ["{", "[]", '{"assets":[]}', '{"assets":[{"id":"x"}]}']) {
    data.setData(ASSET_DRAG, text);
    expect(readCarried(data)).toBeNull();
  }
});
