import { afterEach, describe, expect, it, vi } from "vitest";
import { isNewer, newerRelease } from "./releases.ts";

const release = (tag: string, ...files: string[]) => ({
  tag_name: tag,
  html_url: `https://github.com/AbdullahXS/project-rune/releases/tag/${tag}`,
  draft: false,
  assets: files.map((name) => ({ name })),
});
const answer = (list: unknown, ok = true) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok, status: ok ? 200 : 403, json: async () => list })),
  );
afterEach(() => vi.unstubAllGlobals());

describe("newer versions", () => {
  it("are told apart as semver.org says", () => {
    const order = [
      "0.5.0-alpha.1",
      "0.5.0-alpha.2",
      "0.5.0-alpha.10",
      "0.5.0-beta",
      "0.5.0-beta.1",
    ];
    order.push("0.5.0", "0.5.1", "0.10.0", "1.0.0");
    order.forEach((version, at) => {
      expect(isNewer(version, version)).toBe(false);
      for (const older of order.slice(0, at)) {
        expect(isNewer(version, older), `${version} after ${older}`).toBe(true);
        expect(isNewer(older, version), `${older} before ${version}`).toBe(false);
      }
    });
  });

  it("are found only where there is a file for this system", async () => {
    answer([
      release("v0.7.0", "Rune_0.7.0_x64-setup.exe"),
      release("v0.6.0", "Rune_0.6.0_x64-setup.exe", "Rune_0.6.0_android.apk"),
      { ...release("v0.6.5", "Rune.apk"), draft: true },
      release("updates", "latest.json"),
      release("v0.5.5", "Rune.apk"),
    ]);
    const found = await newerRelease("android", "0.5.0-beta.1");
    expect(found?.version).toBe("0.6.0");
    expect(found?.page).toMatch(/\/tag\/v0\.6\.0$/);
    expect(await newerRelease("android", "0.6.0")).toBeNull();
    expect(await newerRelease("macos", "0.5.0")).toBeNull();
  });

  it("are not looked for on an iPhone, and a refusal is an error", async () => {
    answer([]);
    expect(await newerRelease("ios", "0.5.0")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    answer({}, false);
    await expect(newerRelease("android", "0.5.0")).rejects.toThrow("403");
  });
});
