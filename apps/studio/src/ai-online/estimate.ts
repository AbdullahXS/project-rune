/**
 * How many tokens a question is, guessed on this computer: asking the service would mean sending
 * it. Text in Latin letters runs at three to five letters a token; most other writing at about one
 * a letter, and picture characters at up to three. The guess leans high, and `Usage.ratio`
 * corrects it from what the service counted before.
 */
import type { Picture, Question } from "./providers/types.ts";

export function textTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    if (code < 128) ascii++;
    // Accented Latin letters stay part of their word.
    else if (code < 0x250) other += 0.6;
    else other += code > 0xffff ? 3 : 1.2;
  }
  return Math.ceil(ascii / 3.2 + other);
}

/** Anthropic counts one token for each square of 28 pixels; others count less. */
export const pictureTokens = (p: Pick<Picture, "width" | "height">) =>
  Math.ceil(p.width / 28) * Math.ceil(p.height / 28);

export function questionTokens(q: Omit<Question, "model" | "most">, ratio = 1): number {
  const words = textTokens(q.rules) + textTokens(q.text) + textTokens(JSON.stringify(q.schema));
  const pictures = q.pictures.reduce((sum, p) => sum + pictureTokens(p), 0);
  // What services add around a question.
  return Math.ceil((words + pictures + 60) * ratio);
}
