import type { InstanceOverride, RuneNode } from "./schema/nodes.ts";
import type { StyleKey } from "./schema/style.ts";
import { adjustRuns } from "./text-runs.ts";

/** Styles that place an element in its parent. They belong to the instance, not to the component. */
export const PLACEMENT_KEYS = [
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "zIndex",
  "alignSelf",
  "justifySelf",
  "flexGrow",
  "flexShrink",
  "order",
  "gridColumnSpan",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
] as const satisfies readonly StyleKey[];

const TEXT_KEY = { text: "text", heading: "text", link: "text", button: "label" } as const;

/** The node as one instance shows it. Overrides that don't apply to the node's type are ignored. */
export function applyOverride(node: RuneNode, override: InstanceOverride | undefined): RuneNode {
  if (!override) return node;
  const props: Record<string, unknown> = { ...node.props };
  if (override.text !== undefined && node.type in TEXT_KEY) {
    const max = node.type === "button" ? 200 : node.type === "text" ? 10000 : 500;
    const text = override.text.slice(0, max);
    props[TEXT_KEY[node.type as keyof typeof TEXT_KEY]] = text;
    if ("runs" in node.props && node.props.runs) {
      props.runs = adjustRuns(node.props.text, node.props.runs, text);
    }
  }
  if (override.href !== undefined && (node.type === "link" || node.type === "button")) {
    props.href = override.href;
  }
  if (override.assetId !== undefined && "assetId" in node.props) props.assetId = override.assetId;
  const { hidden: _hidden, ...rest } = node;
  const hidden = override.hidden ?? node.hidden;
  return { ...rest, ...(hidden && { hidden: true }), props } as RuneNode;
}
