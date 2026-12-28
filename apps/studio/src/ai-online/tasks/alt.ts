/** Descriptions of pictures for people who cannot see them. */
import type { ImageAsset, RuneNode } from "@rune/document";
import { z } from "zod";
import { sanitizePlainText } from "../../editor/canvas/inline-edit.ts";
import { smallPicture } from "../pictures.ts";
import { AiProblem } from "../problem.ts";
import { type Choice, message, RULES, type Task } from "../proposal.ts";
import { shortNames, targets, type Where } from "../targets.ts";

export const PICTURES_AT_ONCE = 6;

const Alts = z.strictObject({
  pictures: z
    .array(
      z.strictObject({
        id: z.string().max(10),
        alt: z.string().max(2000),
        decorative: z.boolean(),
      }),
    )
    .max(PICTURES_AT_ONCE),
});
type AltsAnswer = z.infer<typeof Alts>;

const ALT_RULES = `${RULES}
Write alternative text for each picture, in the order given, for people who cannot see it. Say what matters in it for this page, in one sentence of at most 125 characters, in the language of the page. Do not begin with "Picture of". Do not guess who a person is. Write out important words visible in the picture. decorative is true, and alt "", only if the picture adds nothing.`;

const described = (node: RuneNode) => Boolean(node.a11y?.alt?.trim() || node.a11y?.decorative);

/** The chosen pictures; without a selection, those on the page that still need words. */
export function pictureNodes(where: Where): { node: RuneNode; asset: ImageAsset }[] {
  const { nodes, all } = targets(where);
  return nodes.flatMap((node) => {
    if (node.type !== "image" || (all && described(node))) return [];
    const asset = node.props.assetId ? where.doc.assets[node.props.assetId] : undefined;
    return asset?.kind === "image" ? [{ node, asset }] : [];
  });
}

/** Text near a picture says what it is there for. */
function nearby(where: Where, node: RuneNode): string {
  const parent = node.parentId ? where.doc.nodes[node.parentId] : undefined;
  const words = (parent?.children ?? []).flatMap((id) => {
    const near = where.doc.nodes[id];
    return near && !near.hidden && (near.type === "heading" || near.type === "text")
      ? [near.props.text]
      : [];
  });
  return words.join(" ").slice(0, 200);
}

export async function describePictures(
  where: Where,
  wish: string,
  signal: AbortSignal,
  shrink = smallPicture,
): Promise<Task<AltsAnswer>> {
  const found = pictureNodes(where).slice(0, PICTURES_AT_ONCE);
  if (found.length === 0) throw new AiProblem("Every picture here already has a description.");
  const pictures = [];
  // One after another: a decoded photo takes a lot of memory.
  for (const { node, asset } of found) pictures.push(await shrink(node, asset, signal));
  const names = shortNames(found.map((f) => f.node.id));
  return {
    rules: ALT_RULES,
    text: message(
      wish.trim().slice(0, 500) || "Describe these pictures",
      found.map(({ node }) => ({ id: names.of(node.id), near: nearby(where, node) })),
    ),
    pictures,
    answer: Alts,
    room: found.length * 90 + 50,
    propose(answer) {
      const choices: Choice[] = [];
      const seen = new Set<string>();
      for (const { id: name, alt, decorative } of answer.pictures) {
        const id = names.id(name);
        const node = id ? where.doc.nodes[id] : undefined;
        if (!id || !node || seen.has(id)) {
          throw new AiProblem("The answer named a picture that was not sent. Nothing was changed.");
        }
        seen.add(id);
        const words = decorative ? "" : sanitizePlainText(alt, "heading");
        if (!words && !decorative) continue;
        const asset = found.find((f) => f.node.id === id)?.asset;
        choices.push({
          id,
          title: node.name ?? asset?.name ?? "Picture",
          ...(node.a11y?.alt && { before: node.a11y.alt }),
          after: words || "Decorative, skipped by screen readers",
          ops: [
            { type: "node.updateA11y", params: { nodeId: id, a11y: { alt: words, decorative } } },
          ],
          about: [id],
        });
      }
      if (choices.length === 0) throw new AiProblem("The service suggested no changes.");
      return {
        label: "Describe pictures",
        pick: "many",
        choices,
        pageId: where.activePageId,
        base: where.doc,
      };
    },
  };
}
