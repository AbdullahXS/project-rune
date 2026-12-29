import { afterEach, describe, expect, it, vi } from "vitest";

const tauri = vi.hoisted(() => ({ on: true }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => tauri.on }));

import { appName, device, isPhone, schemeOrigin, vaultName } from "./device.ts";

const as = (system: string, computer = true) =>
  vi.stubGlobal("__RUNE_DEVICE__", {
    system,
    service: false,
    updates: false,
    windows: computer,
  });

afterEach(() => {
  tauri.on = true;
  vi.unstubAllGlobals();
});

describe("what the device offers", () => {
  it("is nothing in a browser", () => {
    tauri.on = false;
    as("macos");
    expect(device()).toBeNull();
    expect(isPhone()).toBe(false);
    expect(appName()).toBe("Web app");
  });

  it("is what the app says, and Windows when an older one says nothing", () => {
    expect(device()).toEqual({ system: "windows", service: true, updates: true, windows: true });
    as("ios", false);
    expect(device()?.service).toBe(false);
    expect(isPhone()).toBe(true);
    expect([appName(), vaultName()]).toEqual(["iOS app", "the Keychain"]);
  });

  it("finds the app's own fonts under the address each system gives them", async () => {
    const google = "https://fonts.googleapis.com/css2?family=Inter";
    const at = async (system: string) => {
      as(system);
      // The address is settled when the page loads.
      vi.resetModules();
      const { APP_FONTS_POLICY, fontSource } = await import("../features/fonts.ts");
      return [fontSource(google), APP_FONTS_POLICY];
    };
    const web = ["http://rune-fonts.localhost/css2?family=Inter", "http://rune-fonts.localhost"];
    const apple = ["rune-fonts://localhost/css2?family=Inter", "rune-fonts:"];
    expect(await at("windows")).toEqual(web);
    expect(await at("android")).toEqual(web);
    expect(await at("macos")).toEqual(apple);
    expect(await at("ios")).toEqual(apple);
    expect(schemeOrigin("rune-ext")).toBe("rune-ext://localhost");
    tauri.on = false;
    const { fontSource } = await import("../features/fonts.ts");
    expect(fontSource(google)).toBe(google);
  });
});
