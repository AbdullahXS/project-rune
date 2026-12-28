// @vitest-environment node
import { bounds, readMesh } from "@rune/mesh";
import { beforeAll, expect, it, vi } from "vitest";
import type { SceneFileResult } from "./scene-file.worker.ts";

let open: (name: string, text: string) => Promise<SceneFileResult>;
beforeAll(async () => {
  const scope: {
    onmessage?: (e: { data: File }) => Promise<void>;
    postMessage?: (r: SceneFileResult) => void;
  } = {};
  vi.stubGlobal("self", scope);
  await import("./scene-file.worker.ts");
  open = async (name, text) => {
    let result: SceneFileResult | null = null;
    scope.postMessage = (r) => {
      result = r;
    };
    await scope.onmessage?.({ data: new File([text], name) });
    if (!result) throw new Error("no answer");
    return result;
  };
});

it("reads an OBJ file as a mesh around its own middle", async () => {
  const found = await open(
    "part.obj",
    "v 10 0 0\nv 14 0 0\nv 14 2 0\nv 10 2 0\nusemtl Steel\nf 1 2 3 4\n",
  );
  if (!found.ok || found.kind !== "mesh") throw new Error("not a mesh");
  expect(found).toMatchObject({ materials: ["Steel"], stats: { points: 4, faces: 1 } });
  expect(found.size).toEqual([4, 2, 0]);
  expect(bounds(readMesh(found.bytes)).min).toEqual([-2, -1, 0]);
});

it("refuses a file that is none, in words", async () => {
  for (const text of ["", "f 1 2 3\n", "v nan 1 2\nf 1 1 1\n"]) {
    const found = await open("bad.obj", text);
    // Refused by the reader, not by something that broke on the way.
    expect(found.ok ? "" : found.message).toMatch(/./);
    expect(found).not.toMatchObject({ message: "The file could not be opened." });
  }
});
