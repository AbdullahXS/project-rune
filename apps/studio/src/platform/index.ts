import { isTauri } from "@tauri-apps/api/core";
import { createDesktopPlatform } from "./desktop.ts";
import type { PlatformAdapter } from "./types.ts";
import { createWebPlatform } from "./web.ts";

let platform: PlatformAdapter | undefined;

/** IndexedDB in browsers; files owned by the Rust side in the desktop app. */
export function getPlatform(): PlatformAdapter {
  platform ??= isTauri() ? createDesktopPlatform() : createWebPlatform();
  return platform;
}

export type { BrandKit, CloudLink, PlatformAdapter, ProjectSummary } from "./types.ts";
