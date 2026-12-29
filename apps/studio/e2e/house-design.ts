/** A real design for the delivery stories: a flyer and a business card of one estate agent. */
import type { RuneDocument } from "@rune/document";
import { createGraphicProject } from "@rune/patterns/graphic";

export const PHONE = "020 555 0142";

/** The names and numbers of the samples change; these tests have their own. */
const FLYER = {
  "Medlar Homes · 030 23125 142 · €465,000": `Juniper Homes · ${PHONE} · €465,000`,
};
const CARD = {
  "Studio Vesterlo": "Juniper Homes",
  "Identity and wayfinding": "Homes with a garden",
  "Ingrid Solberg": "Isabel Hart",
  "Design director": "Sales",
  "ingrid@studiovesterlo.example": "isabel@juniperhomes.example",
  "+47 55 55 01 90": PHONE,
  "Strandgaten 8, Bergen": "3 Harbour Road, Whitby",
};

function rewrite(doc: RuneDocument, words: Record<string, string>) {
  const left = new Set(Object.keys(words));
  for (const node of Object.values(doc.nodes)) {
    const props = node.props as { text?: string };
    const to = props.text && words[props.text];
    if (!to) continue;
    left.delete(props.text as string);
    props.text = to;
  }
  if (left.size) throw new Error(`the sample no longer says: ${[...left].join(", ")}`);
}

/** Three pages: the flyer and the back of the card show the number, the front does not. */
export function houseDesign(): RuneDocument {
  // Projects are frozen: work on copies.
  const flyer = structuredClone(createGraphicProject("gfx-flyer-house", { name: "Open house" }));
  const card = structuredClone(createGraphicProject("gfx-card-studio", { name: "Card" }));
  const right = Math.max(
    ...Object.values(flyer.pages).map((p) => (p.position?.x ?? 0) + (p.artboard?.width ?? 0)),
  );
  rewrite(flyer, FLYER);
  rewrite(card, CARD);
  const taken = new Set(Object.values(flyer.pages).map((p) => p.slug));
  for (const [index, id] of card.pageOrder.entries()) {
    const page = card.pages[id];
    if (!page) continue;
    page.name = index === 0 ? "Card front" : "Card back";
    page.slug = taken.has(page.slug) ? `card-${index + 1}` : page.slug;
    taken.add(page.slug);
    page.position = { x: (page.position?.x ?? 0) + right + 200, y: page.position?.y ?? 0 };
  }
  const first = flyer.pages[flyer.pageOrder[0] as string];
  if (first) first.name = "Flyer";
  return {
    ...flyer,
    pageOrder: [...flyer.pageOrder, ...card.pageOrder],
    pages: { ...flyer.pages, ...card.pages },
    nodes: { ...flyer.nodes, ...card.nodes },
    assets: { ...flyer.assets, ...card.assets },
  };
}
