import { loadPhysics, type PhysicsWorld, simulate } from "@rune/physics";

export type PhysicsReply =
  | { type: "progress"; done: number }
  | { type: "done"; rested: boolean; poses: Map<string, Float32Array<ArrayBuffer>> }
  | { type: "failed"; message: string }
  /** This place does not let the engine run. */
  | { type: "barred" };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<PhysicsWorld>) => void) | null;
  postMessage(reply: PhysicsReply, transfer?: Transferable[]): void;
};
scope.onmessage = async ({ data }) => {
  try {
    await loadPhysics();
  } catch {
    return scope.postMessage({ type: "barred" });
  }
  try {
    const { rested, poses } = simulate(data, (done) =>
      scope.postMessage({ type: "progress", done }),
    );
    const own = new Map([...poses].map(([id, p]) => [id, new Float32Array(p)]));
    scope.postMessage(
      { type: "done", rested, poses: own },
      [...own.values()].map((p) => p.buffer),
    );
  } catch (error) {
    scope.postMessage({
      type: "failed",
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
