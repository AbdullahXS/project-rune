/** Two looks of the same element, side by side: try something else without losing what you had. */
import type { RuneNode, StyleSet } from "@rune/document";
import { Check } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { run, targetsOf } from "../commands.ts";
import { useEditorStore } from "../store-context.tsx";
import { copiedStyle } from "../style-clipboard.ts";
import { ElementPreview } from "./ElementPreview.tsx";
import { groupsIn, type PasteGroup, pasteParts, wear } from "./looks.ts";
import { sameValues } from "./states/state-model.ts";

/** Both looks of an element, for as long as the editor is open. The worn one follows the edits. */
interface Pair {
  A: StyleSet;
  B: StyleSet;
  wearing: "A" | "B";
}
const pairs = new Map<string, Pair>();
const listeners = new Set<() => void>();
const set = (id: string, pair: Pair | null) => {
  if (pair) pairs.set(id, pair);
  else pairs.delete(id);
  for (const l of listeners) l();
};

function usePair(id: string): Pair | undefined {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pairs.get(id),
  );
}

/** What the element looks like now becomes A; changes from here on go into B. */
export function startPair(node: RuneNode): void {
  const now = structuredClone(node.style);
  set(node.id, { A: now, B: now, wearing: "B" });
}

/** Undo can put the other look back on; then that is the one being worn. */
export function wornLook(pair: Pair, style: StyleSet): "A" | "B" {
  const other = pair.wearing === "A" ? "B" : "A";
  return sameValues(style, pair[other]) && !sameValues(style, pair[pair.wearing])
    ? other
    : pair.wearing;
}

const NOTHING = {};

export function LooksBar({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const pair = usePair(node.id);
  if (!pair) return null;
  const worn = wornLook(pair, node.style);
  const swap = (to: "A" | "B") => {
    if (to === worn) return;
    run(store, wear(node, pair[to]), `Look ${to}`);
    set(node.id, { ...pair, [worn]: structuredClone(node.style), wearing: to });
  };
  return (
    <section className="lk" aria-label="Two looks">
      <div className="lk-cells" role="radiogroup" aria-label="Look">
        {(["A", "B"] as const).map((name) => (
          // biome-ignore lint/a11y/useSemanticElements: a picture of the element in a single choice
          <button
            key={name}
            type="button"
            role="radio"
            className="st-cell"
            aria-checked={name === worn}
            onClick={() => swap(name)}
          >
            <ElementPreview
              nodeId={node.id}
              look={NOTHING}
              height={64}
              {...(name !== worn && { style: pair[name] })}
            />
            <span>{name}</span>
          </button>
        ))}
      </div>
      <Button variant="ghost" onPress={() => set(node.id, null)}>
        <Check size={14} strokeWidth={1.5} aria-hidden /> Keep {worn}
      </Button>
    </section>
  );
}

/** A checklist of what to take over from the copied element. */
export function PasteDialog({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const source = copiedStyle();
  const offered = source ? groupsIn(source) : [];
  const [chosen, setChosen] = useState(
    () => new Set<PasteGroup>(offered.filter((g) => g !== "Size" && g !== "Position")),
  );
  const paste = () => {
    const { doc } = store.getState();
    if (source) {
      run(
        store,
        targetsOf(store).flatMap((id) => pasteParts(doc.nodes[id]!, source, chosen)),
        "Paste properties",
      );
    }
    onClose();
  };
  return (
    <Dialog title="Paste properties" isOpen onOpenChange={(open) => !open && onClose()}>
      <div className="pp">
        {offered.map((group) => (
          <label key={group} className="si-check">
            <input
              type="checkbox"
              checked={chosen.has(group)}
              onChange={(e) => {
                const next = new Set(chosen);
                if (e.target.checked) next.add(group);
                else next.delete(group);
                setChosen(next);
              }}
            />
            {group}
          </label>
        ))}
      </div>
      <Button variant="primary" isDisabled={chosen.size === 0} onPress={paste}>
        Paste
      </Button>
    </Dialog>
  );
}
