/** The words and pictures a design is made of, read back from an existing one. */
import type { RuneDocument, RuneNode } from "@rune/document";
import { measure } from "./measure.ts";

export interface Content {
  eyebrow?: string | undefined;
  title?: string | undefined;
  text?: string | undefined;
  items?: readonly string[] | undefined;
  action?: string | undefined;
  /** Ids of image and vector assets in `assets` of the request. */
  pictures?: readonly string[] | undefined;
}

export function contentOf(doc: RuneDocument, pageId: string): Content {
  const page = measure(doc, pageId);
  const boxes = page.boxes;
  const texts = boxes.filter((b) => b.text?.content.trim() && b.node.type !== "button");
  const title = texts.reduce<(typeof texts)[number] | undefined>(
    (best, b) => (!best || b.text!.size > best.text!.size ? b : best),
    undefined,
  );
  const rest = texts.filter((b) => b !== title);
  const titleAt = title ? boxes.indexOf(title) : 0;
  const eyebrow = rest.find((b) => boxes.indexOf(b) < titleAt && b.text!.content.length <= 60);
  const body = rest
    .filter((b) => b !== eyebrow && b.text!.content.length > 40)
    .sort((a, b) => b.text!.content.length - a.text!.content.length)[0];
  const action = boxes.find((b) => b.node.type === "button" && b.text?.content.trim());
  // Everything else is kept as a list, so no words are lost.
  const items = rest.filter((b) => b !== eyebrow && b !== body).map((b) => b.text!.content);
  // Photographs and drawings alike; a mark no bigger than an icon is decoration.
  const least = page.width * Math.min(page.width, page.height) * 0.008;
  const pictures = boxes
    .filter((b) => (b.node.type === "image" || b.node.type === "vector") && !b.node.hidden)
    .filter((b) => b.node.name !== "Style ornament" && b.width * b.height >= least)
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .flatMap((b) => {
      const id = (b.node.props as { assetId?: string }).assetId;
      return id ? [id] : [];
    });
  return {
    eyebrow: eyebrow?.text?.content,
    title: title?.text?.content,
    text: body?.text?.content,
    items,
    action: action?.text?.content,
    pictures: [...new Set(pictures)],
  };
}
