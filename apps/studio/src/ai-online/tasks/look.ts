/** Colours and type from a description. The AI names a colour; Rune makes the readable palette. */
import {
  checkPalette,
  paletteFromBrandColor,
  paletteOperations,
  TYPE_PAIRINGS,
  typePairingOperations,
} from "@rune/presets";
import { z } from "zod";
import { sanitizePlainText } from "../../editor/canvas/inline-edit.ts";
import { AiProblem } from "../problem.ts";
import { type Choice, message, RULES, type Task } from "../proposal.ts";
import type { Where } from "../targets.ts";

const Looks = z.strictObject({
  looks: z
    .array(
      z.strictObject({
        name: z.string().max(100),
        reason: z.string().max(400),
        accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        ground: z.enum(["light", "dark"]),
        type: z.enum(TYPE_PAIRINGS.map((p) => p.id) as [string, ...string[]]),
      }),
    )
    .min(1)
    .max(3),
});
type LooksAnswer = z.infer<typeof Looks>;

const LOOK_RULES = `${RULES}
Suggest three clearly different looks for the request. accent: the main colour as #rrggbb. ground: whether the page is light or dark. type: one of these pairs of typefaces:
${TYPE_PAIRINGS.map((p) => `${p.id}: ${p.tags.join(", ")}`).join("\n")}
name: two or three words. reason: one short sentence, in the language of the request.`;

export function suggestLook(where: Where, description: string): Task<LooksAnswer> {
  const wanted = description.trim();
  if (!wanted) throw new AiProblem("Describe the look first.");
  const { doc } = where;
  return {
    rules: LOOK_RULES,
    text: message(wanted.slice(0, 2000), {}),
    pictures: [],
    answer: Looks,
    room: 350,
    propose({ looks }) {
      const choices = looks.flatMap((look, i): Choice[] => {
        const pairing = TYPE_PAIRINGS.find((p) => p.id === look.type);
        const colours = paletteFromBrandColor(look.accent, look.ground);
        if (!pairing || checkPalette(colours).some((c) => !c.ok)) return [];
        return [
          {
            id: String(i),
            title: sanitizePlainText(look.name, "heading") || pairing.name,
            after: sanitizePlainText(look.reason, "heading"),
            note: pairing.name,
            colours: [colours.bg, colours.surface, colours.text, colours.accent],
            ops: [
              ...paletteOperations(doc.dna, colours),
              ...typePairingOperations(doc.dna, pairing),
            ],
            about: ["dna"],
          },
        ];
      });
      if (choices.length === 0) throw new AiProblem("None of the suggested colours can be read.");
      return {
        label: "Change look",
        pick: "one",
        choices,
        pageId: where.activePageId,
        base: doc,
      };
    },
  };
}
