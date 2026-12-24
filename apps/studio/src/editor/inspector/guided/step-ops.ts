/** Taking a step back, and giving its answers to other elements. */
import type { Operation, RuneDocument, RuneNode, StyleKey, StyleTarget } from "@rune/document";
import { sameValues } from "../states/state-model.ts";
import { belongs, isAlike, type StepId, targetsOf } from "./steps.ts";

export type Before = Pick<RuneNode, "style" | "motion" | "props">;
export const keep = (node: RuneNode): Before => ({
  style: node.style,
  motion: node.motion,
  props: node.props,
});

const whole = (step: StepId) => step === "phone" || step === "movement";

/** What makes the step of one element the same as in `source`; empty when it already is. */
export function matchStep(
  node: RuneNode,
  source: Before,
  step: StepId,
  now: StyleTarget,
): Operation[] {
  const ops: Operation[] = targetsOf(step, now).flatMap((target) => {
    const own = (node.style[target] ?? {}) as Record<string, unknown>;
    const wanted = (source.style[target] ?? {}) as Record<string, unknown>;
    const ours = (key: string) => whole(step) || belongs(step, key as StyleKey);
    const set = Object.fromEntries(
      Object.entries(wanted).filter(([k, v]) => ours(k) && !sameValues(own[k], v)),
    );
    const unset = Object.keys(own).filter((k) => ours(k) && !Object.hasOwn(wanted, k));
    if (Object.keys(set).length === 0 && unset.length === 0) return [];
    return [
      {
        type: "node.updateStyle",
        params: { nodeId: node.id, target, set, ...(unset.length > 0 && { unset }) },
      },
    ];
  });
  if (step === "movement" && !sameValues(node.motion, source.motion)) {
    ops.push({
      type: "node.updateMotion",
      params: { nodeId: node.id, motion: source.motion ?? null },
    });
  }
  return ops;
}

/** A picture also keeps its crop and its treatment in what it is made of. */
export function resetOps(
  node: RuneNode,
  before: Before,
  step: StepId,
  now: StyleTarget,
): Operation[] {
  const ops = matchStep(node, before, step, now);
  if (step === "picture" && !sameValues(node.props, before.props)) {
    const unset = Object.keys(node.props).filter((k) => !Object.hasOwn(before.props, k));
    ops.push({
      type: "node.updateProps",
      params: {
        nodeId: node.id,
        props: before.props as Record<string, unknown>,
        ...(unset.length > 0 && { unset }),
      },
    });
  }
  return ops;
}

/** Other elements like this one on the same page, as far as they may be changed. */
export function similarTo(
  doc: RuneDocument,
  rootId: string,
  node: RuneNode,
  without: readonly string[],
): RuneNode[] {
  const found: RuneNode[] = [];
  // Every group is a frame; one is only like another when it holds the same things.
  const holds = (n: RuneNode) => n.children.map((id) => doc.nodes[id]?.type).join();
  const alike = (n: RuneNode) =>
    isAlike(node, n) && ((n.type !== "frame" && n.type !== "section") || holds(n) === holds(node));
  const walk = (id: string) => {
    const at = doc.nodes[id];
    if (!at || at.locked) return;
    if (alike(at) && !without.includes(id)) found.push(at);
    at.children.forEach(walk);
  };
  walk(rootId);
  return found;
}
