import type { PlatformAdapter } from "./types.ts";
import { createWebPlatform } from "./web.ts";

let platform: PlatformAdapter | undefined;

/** Web adapter only. The desktop (Tauri) adapter is added in Phase 8 behind this same function. */
export function getPlatform(): PlatformAdapter {
  platform ??= createWebPlatform();
  return platform;
}

export type { BrandKit, CloudLink, PlatformAdapter, ProjectSummary } from "./types.ts";
