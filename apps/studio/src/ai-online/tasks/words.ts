/** Rewrites, shortens, translates or changes the tone of the texts a person chose. */
import type { RuneNode } from "@rune/document";
import { z } from "zod";
import { editableText, sanitizePlainText } from "../../editor/canvas/inline-edit.ts";
import { textTokens } from "../estimate.ts";
import { AiProblem } from "../problem.ts";
import { type Choice, message, RULES, type Task } from "../proposal.ts";
import { shortNames, targets, type Where } from "../targets.ts";

export const WAYS = ["rewrite", "shorten", "translate", "tone"] as const;
export type Way = (typeof WAYS)[number];
export const TONES = ["friendly", "formal", "confident", "playful", "plain"] as const;

const Texts = z.strictObject({
  texts: z.array(z.strictObject({ id: z.string().max(10), text: z.string().max(12_000) })).max(400),
});
type TextsAnswer = z.infer<typeof Texts>;

const DO: Record<Way, (detail: string) => string> = {
  rewrite: (d) => `Rewrite each text so that it reads better${d ? `. Wishes: ${d}` : ""}`,
  shorten: (d) =>
    `Shorten each text to about half, keeping what matters${d ? `. Wishes: ${d}` : ""}`,
  translate: (d) => `Translate each text into ${d}`,
  tone: (d) => `Change the tone of each text to: ${d}`,
};
const NAME: Record<Way, string> = {
  rewrite: "Rewrite text",
  shorten: "Shorten text",
  translate: "Translate text",
  tone: "Change tone",
};

const WORD_RULES = `${RULES}
Return every text with its id. Keep names, numbers, web and e-mail addresses exactly. Keep the language unless a translation is asked for. A heading, button or link stays one short line. Return a text unchanged if nothing needs to change.`;

/** Numbers and addresses, in a form that ignores how a language writes thousands. */
export function facts(text: string): string[] {
  const addresses = text.match(/https?:\/\/[^\s<>"')]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [];
  const rest = addresses.reduce((t, a) => t.replace(a, " "), text);
  const numbers =
    rest.match(/\p{Nd}+(?:[.,’'\u00a0\u202f ]\p{Nd}{3}(?!\p{Nd})|[.,:]\p{Nd}+)*/gu) ?? [];
  return [
    ...addresses.map((a) => a.replace(/[.,;:]+$/, "")),
    ...numbers.map((n) => n.replace(/\P{Nd}/gu, "")),
  ];
}

/** What a new text lost of the old one, or added to it. */
export function changedFacts(before: string, after: string): string[] {
  const old = facts(before);
  const now = facts(after);
  return [
    ...new Set([...old.filter((f) => !now.includes(f)), ...now.filter((f) => !old.includes(f))]),
  ];
}

export const wordNodes = (where: Where): RuneNode[] =>
  targets(where).nodes.filter((node) => editableText(node)?.value.trim());

export function changeWords(where: Where, way: Way, detail: string): Task<TextsAnswer> {
  const nodes = wordNodes(where);
  if (nodes.length === 0) throw new AiProblem("There is no text here to work on.");
  if (nodes.length > 400) throw new AiProblem("This is too much text at once. Select a part.");
  const wish = detail.trim().slice(0, 500);
  if (way === "translate" && !wish) throw new AiProblem("Say which language.");
  const names = shortNames(nodes.map((n) => n.id));
  const content = nodes.map((node) => ({
    id: names.of(node.id),
    kind: node.type,
    text: editableText(node)?.value ?? "",
  }));
  const size = content.reduce((sum, c) => sum + textTokens(c.text) + 14, 0);
  return {
    rules: WORD_RULES,
    text: message(DO[way](wish || "plain"), content),
    pictures: [],
    answer: Texts,
    // Other writing may take more tokens than the original.
    room: Math.ceil(size * (way === "translate" ? 2 : 1.2)) + 50,
    propose({ texts }) {
      const choices: Choice[] = [];
      const seen = new Set<string>();
      for (const { id: name, text } of texts) {
        const id = names.id(name);
        const node = id ? where.doc.nodes[id] : undefined;
        const old = node && editableText(node);
        if (!id || !node || !old || seen.has(id)) {
          throw new AiProblem("The answer named a text that was not sent. Nothing was changed.");
        }
        seen.add(id);
        const after = sanitizePlainText(text, node.type);
        if (!after.trim() || after === old.value) continue;
        if (way === "shorten" && after.length >= old.value.length) continue;
        const lost = changedFacts(old.value, after);
        choices.push({
          id,
          title: old.value.slice(0, 80),
          before: old.value,
          after,
          ...(lost.length > 0 && { note: `Check: ${lost.slice(0, 4).join(", ")}` }),
          ops: [{ type: "node.updateProps", params: { nodeId: id, props: { [old.key]: after } } }],
          about: [id],
        });
      }
      if (choices.length === 0) throw new AiProblem("The service suggested no changes.");
      return {
        label: NAME[way],
        pick: "many",
        choices,
        pageId: where.activePageId,
        base: where.doc,
      };
    },
  };
}
