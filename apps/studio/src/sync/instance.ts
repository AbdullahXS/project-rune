import { api } from "../api/client.ts";
import { getPlatform } from "../platform/index.ts";
import { createSyncEngine } from "./engine.ts";

let engine: ReturnType<typeof createSyncEngine> | undefined;

/** App-wide engine bound to the real API client and the web platform adapter. */
export function getSyncEngine() {
  engine ??= createSyncEngine({ api, platform: getPlatform() });
  return engine;
}
