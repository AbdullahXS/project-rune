/** Turns a shape into a pattern without seams, seen in its place while it is being made. */
import { createId, type ImageAsset, type Operation, type RuneNode } from "@rune/document";
import { useMemo, useState } from "react";
import { getPlatform } from "../../platform/index.ts";
import { Button, Dialog, Segmented } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Amount } from "./Amount.tsx";
import { Choice } from "./Preview.tsx";
import { type Motif, type PatternOptions, patternTile, svgUrl, tilePng } from "./pattern.ts";

export default function PatternDialog({
  source,
  name,
  ratio,
  onClose,
}: {
  source: Motif;
  name: string;
  /** Width by height on the page. */
  ratio: number;
  onClose: () => void;
}) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const [options, setOptions] = useState<PatternOptions>({
    layout: "brick",
    size: 48,
    gap: 60,
    turn: 0,
    alternate: false,
    background: null,
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const colours = Object.entries(doc.dna.color).slice(0, 10);
  const resolve = (path: string) => doc.dna.color[path.replace(/^color\./, "")]?.value;
  const set = (patch: Partial<PatternOptions>) => setOptions((o) => ({ ...o, ...patch }));
  // biome-ignore lint/correctness/useExhaustiveDependencies: colours come from the same document
  const tile = useMemo(
    () => patternTile(source, ratio, options, resolve),
    [source, ratio, options, doc.dna],
  );
  const parent = ((): RuneNode | undefined => {
    let at = selection ? doc.nodes[selection] : undefined;
    while (at?.parentId) {
      at = doc.nodes[at.parentId];
      if (at?.type === "section" || at?.type === "frame") return at;
    }
    return undefined;
  })();

  const make = async (fill: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      const bytes = await tilePng(tile);
      const info = await getPlatform().blobs.put(bytes, "image/png");
      const made: ImageAsset = {
        id: createId("a"),
        kind: "image",
        name: `${name} pattern`.slice(0, 120),
        origin: "upload",
        storage: {
          key: `local/${info.sha256}`,
          mime: "image/png",
          bytes: info.size,
          width: tile.width,
          height: tile.height,
          sha256: info.sha256,
        },
      };
      const ops: Operation[] = [{ type: "asset.add", params: { asset: made } }];
      if (fill && parent) {
        const paint = { assetId: made.id, size: "auto" as const, repeat: true };
        const layers = parent.style.base.backgroundLayers;
        ops.push({
          type: "node.updateStyle",
          params: {
            nodeId: parent.id,
            target: "base",
            set: layers
              ? { backgroundLayers: [{ type: "image", ...paint }, ...layers].slice(0, 8) }
              : { backgroundAsset: paint },
            unset: [],
          },
        } as Operation);
      }
      const r = store.getState().dispatch(ops, { label: "Make pattern" });
      if (r.ok) onClose();
      else setProblem(r.error.message);
    } catch {
      setProblem("The pattern could not be drawn.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Pattern" isOpen onOpenChange={(open) => !open && onClose()} wide>
      <div className="pat">
        <div
          className="pat-view"
          data-testid="pattern-preview"
          style={{
            backgroundColor:
              Object.values(doc.dna.color).find((c) => c.role === "bg")?.value ?? "#ffffff",
            backgroundImage: `url("${svgUrl(tile.svg)}")`,
          }}
        />
        <div className="pat-side ct-body">
          <Segmented
            label="Layout"
            value={options.layout}
            options={[
              { id: "grid", label: "Grid" },
              { id: "brick", label: "Brick" },
              { id: "drop", label: "Drop" },
            ]}
            onChange={(layout) => set({ layout })}
          />
          <Amount
            label="Size"
            value={options.size}
            min={8}
            max={200}
            limits={[4, 400]}
            unit="px"
            onChange={(size) => set({ size })}
          />
          <Amount
            label="Gap"
            value={options.gap}
            min={-50}
            max={300}
            unit="%"
            neutral={0}
            onChange={(gap) => set({ gap })}
          />
          <Amount
            label="Turn"
            value={options.turn}
            min={-180}
            max={180}
            unit="°"
            neutral={0}
            onChange={(turn) => set({ turn })}
          />
          <label className="sf-check">
            <input
              type="checkbox"
              checked={options.alternate}
              onChange={(e) => set({ alternate: e.target.checked })}
            />
            Turn every second one back
          </label>
          <div className="sf-swatches" role="radiogroup" aria-label="Background">
            <Choice
              className="ve-swatch"
              data-none=""
              isOn={options.background === null}
              aria-label="No background"
              onClick={() => set({ background: null })}
            />
            {colours.map(([key, c]) => (
              <Choice
                key={key}
                isOn={options.background === c.value}
                aria-label={key}
                title={key}
                style={{ background: c.value }}
                onClick={() => set({ background: c.value })}
              />
            ))}
          </div>
          {problem ? (
            <p className="field-error" role="alert">
              {problem}
            </p>
          ) : null}
          <div className="sf-actions" style={{ marginTop: "auto" }}>
            <Button isDisabled={busy} onPress={() => void make(false)}>
              Add to assets
            </Button>
            {parent ? (
              <Button variant="primary" isDisabled={busy} onPress={() => void make(true)}>
                Fill {parent.type}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
