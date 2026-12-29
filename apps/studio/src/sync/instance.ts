import { api } from "../api/client.ts";
import { getPlatform } from "../platform/index.ts";
import { createSyncEngine } from "./engine.ts";

let engine: ReturnType<typeof createSyncEngine> | undefined;

/** App-wide engine bound to the real API client and the web platform adapter. */
export function getSyncEngine() {
  if (engine) return engine;
  const platform = getPlatform();
  const created = createSyncEngine({ api, platform });
  // Any local write of a linked project is pushed, not only the editor's: renames included.
  const put = platform.projects.put.bind(platform.projects);
  platform.projects.put = async (doc, options) => {
    const stored = await put(doc, options);
    if (stored && options?.cloud === undefined) void created.notifyLocalChange(doc.id);
    return stored;
  };
  engine = created;
  return engine;
}
