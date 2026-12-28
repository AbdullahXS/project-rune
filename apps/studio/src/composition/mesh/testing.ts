import type { Mesh } from "@rune/mesh";
import { insert3d } from "../scene/SceneInsert.tsx";
import type { Session } from "../session.ts";
import { meshAsset } from "./files.ts";

/** For tests: a mesh in a scene of its own, picked. */
export function insertMesh(session: Session, mesh: Mesh): string {
  const fail = (error: unknown) => {
    throw error;
  };
  const asset = meshAsset("Body", mesh, "drawn", fail);
  insert3d(session, { type: "mesh", asset, materials: ["Plastic"], size: [100, 100, 100] });
  const id = session.view.getState().objects.at(-1);
  if (!id) throw new Error("not inserted");
  return id;
}
