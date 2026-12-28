/** Every kept licence of the project, to copy or to set on a page of its own. */
import { createId, type Operation } from "@rune/document";
import { run } from "../../editor/commands.ts";
import { freeName, freeSlug } from "../../editor/pages/page-commands.ts";
import { useEditor, useEditorStore } from "../../editor/store-context.tsx";
import type { EditorStore } from "../../store/editor-store.ts";
import { Button } from "../../ui/primitives.tsx";
import { creditsText } from "../online/credits.ts";
import { FillCredit } from "./FillCredit.tsx";
import { UNKNOWN } from "./link.ts";
import "./link.css";

/** A page of the size of the one on screen with the credits on it. One undo step. */
export function addCreditsPage(store: EditorStore): boolean {
  const { doc, activePageId } = store.getState();
  const text = creditsText(doc);
  if (!text) return false;
  const artboard = doc.pages[activePageId]?.artboard;
  const [pageId, rootId, sectionId] = [createId("p"), createId("n"), createId("n")];
  const name = freeName(doc, "Credits");
  const width = artboard?.width ?? 1440;
  const inset = Math.round(width * 0.06);
  const colour = Object.entries(doc.dna.color).find(([, c]) => c.role === "bg")?.[0];
  const ops: Operation[] = [
    {
      type: "page.add",
      params: {
        pageId,
        rootId,
        name,
        slug: freeSlug(doc, name),
        ...(artboard && { artboard }),
      },
    },
    {
      type: "node.insert",
      params: {
        parentId: rootId,
        node: {
          id: sectionId,
          type: "section",
          style: {
            base: {
              ...(artboard && { position: "relative", width, height: artboard.height }),
              paddingTop: inset,
              paddingBottom: inset,
              paddingLeft: inset,
              paddingRight: inset,
              ...(colour && { backgroundColor: { token: `color.${colour}` } }),
            },
          },
        },
      },
    },
    {
      type: "node.insert",
      params: {
        parentId: sectionId,
        node: {
          id: createId("n"),
          type: "text",
          props: { text: `Credits\n\n${text}`.slice(0, 10_000) },
          style: {
            base: {
              ...(artboard && {
                position: "absolute",
                left: inset,
                top: inset,
                width: width - inset * 2,
              }),
              fontSize: Math.max(12, Math.round(width / 80)),
              whiteSpace: "pre-wrap",
            },
          },
        },
      },
    },
  ];
  return run(store, ops, "Add credits page");
}

export default function CreditsView({
  say,
  onClose,
}: {
  say: (message: string) => void;
  onClose: () => void;
}) {
  const store = useEditorStore();
  const assets = useEditor((s) => s.doc.assets);
  const credited = Object.values(assets).flatMap((asset) => {
    const credit = "credit" in asset ? asset.credit : undefined;
    return credit ? [{ asset, credit }] : [];
  });
  const copy = async () => {
    await navigator.clipboard.writeText(creditsText(store.getState().doc));
    say("Credits copied");
  };
  if (!credited.length) return <p className="hint">Nothing needs a credit</p>;
  return (
    <div className="credits">
      <div className="credits-actions">
        <Button onPress={() => void copy()}>Copy</Button>
        <Button
          onPress={() => {
            if (addCreditsPage(store)) onClose();
            else say("The page could not be added.");
          }}
        >
          Add page
        </Button>
      </div>
      <ul className="stock-list">
        {credited.map(({ asset, credit }) => (
          <li key={asset.id}>
            <span>{asset.name}</span>
            <span className="stock-note">
              {[credit.author, credit.license].filter(Boolean).join(" · ")}
            </span>
            {credit.license === UNKNOWN ? (
              <FillCredit assetId={asset.id} name={asset.name} />
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
