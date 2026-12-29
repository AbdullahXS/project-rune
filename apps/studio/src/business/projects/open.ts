import { navigate } from "../../app/router.ts";
import { getSyncEngine } from "../../sync/instance.ts";
import { keepCopy, readCopies } from "./view-copies.ts";

export type Opened =
  { ok: true; localId: string; open: () => void; missing: number } | { ok: false; message: string };

/**
 * Bring a cloud project into this browser. With `edit` it stays linked and syncs; without, it is a
 * detached copy that never writes back. `open` goes to the editor.
 */
export async function prepareProject(remoteId: string, edit: boolean): Promise<Opened> {
  const engine = getSyncEngine();
  if (edit) {
    const r = await engine.download(remoteId);
    if (!r.ok) return r;
    return {
      ok: true,
      localId: r.data.localId,
      missing: r.data.missing,
      open: () => navigate({ name: "editor", id: r.data.localId }),
    };
  }
  const r = await engine.downloadCopy(remoteId, readCopies()[remoteId]);
  if (!r.ok) return r;
  const { localId, revision, missing } = r.data;
  keepCopy(remoteId, { localId, revision });
  return { ok: true, localId, missing, open: () => navigate({ name: "editor", id: localId }) };
}
