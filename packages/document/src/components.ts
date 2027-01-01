import type { InstanceOverride, RuneNode } from "./schema/nodes.ts";
import type { StyleKey } from "./schema/style.ts";
import { MAX_TEXT } from "./schema/text.ts";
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

/** Every component an instance can show: its own, and those put in place of its parts. */
export const instanceComponents = (node: Extract<RuneNode, { type: "instance" }>): string[] => [
  node.props.componentId,
  ...Object.values(node.props.overrides ?? {}).flatMap((o) => o.componentId ?? []),
];

/** The node as one instance shows it. Overrides that don't apply to the node's type are ignored. */
export function applyOverride(node: RuneNode, override: InstanceOverride | undefined): RuneNode {
  if (!override) return node;
  const props: Record<string, unknown> = { ...node.props };
  if (override.text !== undefined && node.type in TEXT_KEY) {
    const max = node.type === "button" ? 200 : node.type === "text" ? MAX_TEXT : 500;
    const text = override.text.slice(0, max);
    props[TEXT_KEY[node.type as keyof typeof TEXT_KEY]] = text;
    if ("runs" in node.props && node.props.runs) {
      props.runs = adjustRuns(node.props.text, node.props.runs, text);
    }
  }
  if (override.href !== undefined && (node.type === "link" || node.type === "button")) {
    props.href = override.href;
  }
  if (override.assetId !== undefined && "assetId" in node.props) {
    props.assetId = override.assetId;
    // The film belongs to the picture it stood behind.
    delete props.film;
  }
  if (node.type === "instance") {
    if (override.componentId !== undefined) props.componentId = override.componentId;
    if (override.parts) props.overrides = { ...node.props.overrides, ...override.parts };
  }
  const { hidden: _hidden, ...rest } = node;
  const hidden = override.hidden ?? node.hidden;
  return { ...rest, ...(hidden && { hidden: true }), props } as RuneNode;
}
