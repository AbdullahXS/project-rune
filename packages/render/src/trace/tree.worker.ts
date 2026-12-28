import { type Tree, treeOver } from "./tree.ts";

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Float32Array>) => void) | null;
  postMessage(tree: Tree, transfer: Transferable[]): void;
};
scope.onmessage = ({ data }) => {
  const tree = treeOver(data);
  scope.postMessage(tree, [tree.boxes.buffer, tree.links.buffer, tree.order.buffer]);
};
