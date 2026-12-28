import { type Mesh, writeMesh } from "@rune/mesh";
import { reportError } from "../../engine/errors.ts";
import type { Session } from "../session.ts";
import { liveMesh } from "./live.ts";
import { meshState, targetOf, writeMeshStep } from "./state.ts";
import type { UnwrapReply, UnwrapRequest } from "./unwrap.worker.ts";

export interface LayoutResult {
  pieces: number;
  stretch: number;
  filled: number;
}

/** Lays the mesh flat in a worker. Stopping the worker is what cancelling means. */
export function startUnwrap(
  session: Session,
  marked: boolean,
  on: { progress(done: number): void; end(result: LayoutResult | null): void },
): () => void {
  const target = targetOf(session);
  const sha256 = target?.asset.storage.sha256 ?? "";
  const mesh: Mesh | undefined = liveMesh(sha256);
  if (!mesh) {
    on.end(null);
    return () => {};
  }
  const say = (notice: string) => session.view.getState().set({ notice });
  const worker = new Worker(new URL("./unwrap.worker.ts", import.meta.url), { type: "module" });
  const finish = (result: LayoutResult | null) => {
    worker.terminate();
    on.end(result);
  };
  worker.onmessage = ({ data }: MessageEvent<UnwrapReply>) => {
    if (data.type === "progress") return on.progress(data.done);
    if (data.type === "failed") {
      const { message, known } = data;
      say(known ? message : reportError(new Error(message), "unwrap mesh").message);
      return finish(null);
    }
    const { uv, marks, pieces, stretch, filled } = data;
    if (!writeMeshStep(session, "Unwrap", sha256, mesh.with({ uv, marks }))) {
      say("The mesh has changed in the meantime. Unwrap it again.");
      return finish(null);
    }
    meshState(session).setState({ layout: true });
    finish({ pieces, stretch, filled });
  };
  worker.onerror = (event) => {
    say(reportError(new Error(event.message || "worker"), "unwrap mesh").message);
    finish(null);
  };
  const bytes = writeMesh(mesh);
  const request: UnwrapRequest = { bytes, marked, gap: 1 / 256 };
  worker.postMessage(request, [bytes.buffer]);
  return () => finish(null);
}
