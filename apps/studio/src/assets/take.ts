/** Takes a file of My assets into the open project, and into the design where that can show it. */
import { type Asset, createId } from "@rune/document";
import type { Session } from "../composition/session.ts";
import { run } from "../editor/commands.ts";
import { centrePlacement, insertNode } from "../editor/insert.ts";
import { placedSize } from "../editor/vector/drag-place.ts";
import type { EditorStore } from "../store/editor-store.ts";
import type { Entry } from "./catalogue.ts";
import { placeInFilm } from "./film-place.ts";
import { recall } from "./index-db.ts";
import { forProject } from "./mine.ts";

/** Says what happened, in words. */
export async function takeInto(
  store: EditorStore,
  session: Session | null,
  entry: Entry,
): Promise<{ ok: boolean; message: string }> {
  const whole = entry.apart ? await recall("drawings", entry.key) : entry.asset;
  if (!whole) return { ok: false, message: `${entry.name} cannot be put into a design.` };
  return takeAsset(store, session, whole, entry.tags);
}

/** The same for one that comes from a library. */
export async function takeAsset(
  store: EditorStore,
  session: Session | null,
  whole: Asset,
  tags: readonly string[] = whole.tags ?? [],
): Promise<{ ok: boolean; message: string }> {
  const { doc } = store.getState();
  const { asset, isNew } = forProject({ asset: whole, tags: [...tags] }, doc.assets, createId("a"));
  const fresh = isNew ? { ...asset, addedAt: new Date().toISOString() } : asset;
  if (session && fresh.kind !== "font") {
    const refused = await placeInFilm(session, fresh);
    return refused ? { ok: false, message: refused } : { ok: true, message: "" };
  }
  if (isNew && !run(store, [{ type: "asset.add", params: { asset: fresh } }], "Add asset")) {
    return { ok: false, message: `${whole.name} could not be added.` };
  }
  if (session || (fresh.kind !== "image" && fresh.kind !== "vector")) {
    return { ok: true, message: `${whole.name} is in Assets` };
  }
  const tool = fresh.kind === "image" ? "image" : "rectangle";
  const place = { ...centrePlacement(store, tool), size: placedSize(fresh) };
  insertNode(
    store,
    tool,
    place,
    fresh.kind === "image" ? { assetId: fresh.id } : { vector: fresh },
  );
  return { ok: true, message: "" };
}
