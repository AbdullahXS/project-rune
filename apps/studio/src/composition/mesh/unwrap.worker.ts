import { MeshError, readMesh, unwrap } from "@rune/mesh";

export interface UnwrapRequest {
  bytes: Uint8Array<ArrayBuffer>;
  marked: boolean;
  gap: number;
}
export type UnwrapReply =
  | { type: "progress"; done: number }
  | {
      type: "done";
      uv: Float32Array<ArrayBuffer>;
      marks: Uint8Array<ArrayBuffer>;
      pieces: number;
      stretch: number;
      filled: number;
    }
  | { type: "failed"; message: string; known: boolean };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<UnwrapRequest>) => void) | null;
  postMessage(reply: UnwrapReply, transfer?: Transferable[]): void;
};
scope.onmessage = ({ data }) => {
  try {
    const { mesh, ...rest } = unwrap(readMesh(data.bytes), {
      marked: data.marked,
      gap: data.gap,
      onProgress: (done) => scope.postMessage({ type: "progress", done }),
    });
    const uv = new Float32Array(mesh.uv ?? []);
    const marks = new Uint8Array(mesh.marks);
    scope.postMessage({ type: "done", uv, marks, ...rest }, [uv.buffer, marks.buffer]);
  } catch (error) {
    scope.postMessage({
      type: "failed",
      message: error instanceof Error ? error.message : String(error),
      known: error instanceof MeshError,
    });
  }
};
