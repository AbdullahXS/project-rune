/** One page of a bakery, for the tests of languages: a heading, a text, a price with a day, a button. */
import { commit, createDocument, type Operation, sequentialIds } from "@rune/document";

export function bakery() {
  const doc = createDocument({ name: "Bakery", ids: sequentialIds() });
  const pad = { paddingTop: 64, paddingRight: 48, paddingBottom: 64, paddingLeft: 48 };
  const made = commit(
    doc,
    [
      {
        type: "node.insert",
        params: {
          parentId: doc.pages[doc.pageOrder[0] as string]?.rootId,
          node: {
            type: "section",
            style: {
              base: {
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                gap: 16,
                ...pad,
              },
            },
            children: [
              { type: "heading", id: "n_title0001", props: { text: "Fresh bread", level: 1 } },
              { type: "text", id: "n_text00001", props: { text: "Every morning at seven" } },
              {
                type: "text",
                id: "n_price0001",
                props: { text: "{{price: 1200.5 EUR}}, {{date: 2027-03-14}}" },
              },
              { type: "button", id: "n_button0001", props: { label: "Order", href: "/" } },
            ],
          },
        },
      } as Operation,
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(`${made.error.opType}: ${made.error.message}`);
  return made.doc;
}

export const GERMAN = {
  "Fresh bread": "Frisches Brot",
  "Every morning at seven": "Jeden Morgen um sieben",
  Order: "Bestellen",
};
export const ARABIC = {
  "Fresh bread": "خبز طازج",
  "Every morning at seven": "كل صباح في السابعة",
  Order: "اطلب",
};
