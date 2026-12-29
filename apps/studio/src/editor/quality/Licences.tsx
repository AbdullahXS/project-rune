/** Files whose licence is unknown, has ended or ends soon. */
import { type AssetUse, assetUses } from "@rune/document";
import { Copyright } from "lucide-react";
import { useMemo } from "react";
import { dayOf, type LicenceFinding, licenceFindings } from "../../licences/check.ts";
import type { EditorStore } from "../../store/editor-store.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";

const day = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { dateStyle: "medium" });

const WORDS: Record<LicenceFinding["kind"], (until: string) => string> = {
  ended: (until) => `Ended on ${day(until)}`,
  ending: (until) => `Ends on ${day(until)}`,
  unknown: () => "No licence noted",
};

/** Goes to the first place that shows a file. */
function goTo(store: EditorStore, use: AssetUse, show: (nodeId: string) => void) {
  if (use.at === "node") show(use.nodeId);
  else if (use.at === "layer") store.getState().openComposition(use.compositionId);
}

export function Licences({ onShow }: { onShow: (nodeId: string) => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const { assets, nodes, compositions } = doc;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only these parts of the design matter
  const items = useMemo(
    () =>
      licenceFindings(doc, dayOf(new Date())).flatMap((finding) => {
        const uses = assetUses(doc, finding.assetId);
        const use = uses.find((u) => u.at === "node") ?? uses.find((u) => u.at === "layer");
        // A file that nothing uses goes nowhere, so its licence does not matter.
        return uses.length > 0 ? [{ finding, use }] : [];
      }),
    [assets, nodes, compositions],
  );
  if (items.length === 0) return null;
  return (
    <section aria-label="Licences">
      <h3>
        <Copyright size={14} aria-hidden /> Licences ({items.length})
      </h3>
      <ul>
        {items.map(({ finding, use }) => (
          <li key={finding.assetId} data-licence={finding.kind}>
            <button
              type="button"
              className="qp-item"
              disabled={!use}
              onClick={() => use && goTo(store, use, onShow)}
            >
              <strong>{finding.name}</strong>
              <span>{WORDS[finding.kind](finding.until ?? "")}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
