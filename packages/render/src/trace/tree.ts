import { type Bvh, buildBvh } from "@rune/mesh";

export type Tree = Pick<Bvh, "boxes" | "links" | "nodes" | "order">;
export const treeOver = (corners: Float32Array): Tree => {
  const { boxes, links, nodes, order } = buildBvh(corners);
  return { boxes: boxes.slice(0, nodes * 6), links: links.slice(0, nodes * 2), nodes, order };
};

/** Large scenes in a worker, so that the page goes on; small ones are done sooner than it starts. */
export function growTree(corners: Float32Array, signal: AbortSignal): Promise<Tree> {
  if (corners.length < 9 * 20_000 || typeof Worker === "undefined") {
    return Promise.resolve(treeOver(corners));
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./tree.worker.ts", import.meta.url), { type: "module" });
    const stop = () => {
      worker.terminate();
      reject(signal.reason);
    };
    signal.addEventListener("abort", stop, { once: true });
    const done = () => {
      signal.removeEventListener("abort", stop);
      worker.terminate();
    };
    worker.onmessage = ({ data }: MessageEvent<Tree>) => {
      done();
      resolve(data);
    };
    worker.onerror = (e) => {
      done();
      reject(new Error(e.message || "The scene could not be sorted."));
    };
    worker.postMessage(corners);
  });
}
