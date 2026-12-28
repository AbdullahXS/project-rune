/** The part of a linked text that one box shows, for editing it in place. */
import { compose } from "@rune/compiler";
import {
  flowOf,
  normalizeRuns,
  type RuneDocument,
  type RuneNode,
  spliceText,
  textSegments,
} from "@rune/document";
import type { TextStep } from "../text/rich-edit.ts";

type TextNode = Extract<RuneNode, { type: "text" }>;

export interface StoryPart {
  headId: string;
  /** The box with its own words, as they were typed. */
  node: TextNode;
  /** The whole text after an edit of this part. */
  whole(step: TextStep): TextStep;
}

export function storyPart(doc: RuneDocument, nodeId: string): StoryPart | null {
  const flow = flowOf(doc, nodeId);
  const head = flow && doc.nodes[flow.boxes[0]!];
  const own = doc.nodes[nodeId];
  const part = compose(doc).parts.get(nodeId);
  if (!flow || head?.type !== "text" || own?.type !== "text" || !part) return null;
  const { text, runs } = head.props;
  // The last box also holds what does not fit, or nobody could reach it.
  const from = Math.min(part.from, text.length);
  const to = flow.boxes.at(-1) === nodeId ? text.length : Math.max(from, part.to);
  const words = text.slice(from, to);
  const formats = normalizeRuns(
    words,
    runs
      ?.filter((r) => r.end > from && r.start < to)
      .map((r) => ({ ...r, start: Math.max(0, r.start - from), end: r.end - from })),
  );
  const { runs: _runs, ...props } = head.props;
  return {
    headId: head.id,
    node: {
      ...own,
      props: { ...props, text: words, ...(formats.length > 0 && { runs: formats }) },
    },
    whole: ({ value, label }) => ({
      label,
      value: spliceText(text, runs, from, to, textSegments(value.text, value.runs)),
    }),
  };
}
