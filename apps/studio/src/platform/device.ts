/** What the app around this page offers (src-tauri/src/device/mod.rs). In a browser there is none. */
import { isTauri } from "@tauri-apps/api/core";

export interface Device {
  system: "windows" | "macos" | "ios" | "android";
  /** Rune's own service, for work with clients and jobs without a server. */
  service: boolean;
  /** New versions from within Rune. */
  updates: boolean;
  /** Windows that can be closed, and a second one for the panels. */
  windows: boolean;
}

const WINDOWS: Device = { system: "windows", service: true, updates: true, windows: true };

/** The app says so before the page loads; null in a browser. */
export function device(): Device | null {
  if (!isTauri()) return null;
  return (globalThis as { __RUNE_DEVICE__?: Device }).__RUNE_DEVICE__ ?? WINDOWS;
}

export const isPhone = () => device()?.windows === false;

/** Where the page finds a scheme of the app: Apple keeps its name, the others make an address. */
export function schemeOrigin(scheme: string): string {
  const system = device()?.system;
  return system === "macos" || system === "ios"
    ? `${scheme}://localhost`
    : `http://${scheme}.localhost`;
}

const APPS = { windows: "Windows app", macos: "Mac app", ios: "iOS app", android: "Android app" };
export const appName = () => {
  const here = device();
  return here ? APPS[here.system] : "Web app";
};

const VAULTS = {
  windows: "the Windows Credential Manager",
  macos: "the Keychain",
  ios: "the Keychain",
  android: "the Android Keystore",
};
/** Where the app keeps a key or a sign-in. */
export const vaultName = () => VAULTS[device()?.system ?? "windows"];
