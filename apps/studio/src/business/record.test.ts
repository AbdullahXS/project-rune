// @vitest-environment node
import { describe, expect, it } from "vitest";
import { fileHash, MAX_HASH_BYTES } from "./deliveries/hash.ts";
import { qrSvg } from "./parts.tsx";

describe("the delivery record", () => {
  it("hashes a file on the device", async () => {
    expect(await fileHash(new Blob(["abc"]))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    const huge = { size: MAX_HASH_BYTES + 1 } as Blob;
    await expect(fileHash(huge)).rejects.toThrow("Too large");
  });

  it("makes the link's QR code as a vector file", async () => {
    const file = qrSvg("https://rune.example/#/share?token=abc");
    expect(file.type).toBe("image/svg+xml");
    const svg = await file.text();
    expect(svg).toContain('fill="#fff"');
    expect(svg).toMatch(/<path d="M\d+ \d+h1v1h-1z/);
  });
});
