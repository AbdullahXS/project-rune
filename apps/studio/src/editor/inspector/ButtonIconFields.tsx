/** A button's icon: pick, side, remove, or show the icon alone (which needs a spoken name). */
import type { Operation, RuneNode, VectorAsset } from "@rune/document";
import { lazy, Suspense, useState } from "react";
import { Region } from "../../engine/Region.tsx";
import { Button, Segmented } from "../../ui/primitives.tsx";
import { run } from "../commands.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { DraftField } from "./DraftField.tsx";

const LibraryDialog = lazy(() => import("../vector/LibraryDialog.tsx"));

type ButtonNode = Extract<RuneNode, { type: "button" }>;

export function ButtonIconFields({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const button = node as ButtonNode;
  const { icon, label } = button.props;
  const asset = useEditor((s) => (icon ? s.doc.assets[icon.assetId] : undefined));
  const [library, setLibrary] = useState(false);
  const iconOnly = Boolean(icon) && label === "";

  const props = (next: Record<string, unknown>): Operation => ({
    type: "node.updateProps",
    params: { nodeId: node.id, props: next },
  });
  const spoken = (text: string): Operation => ({
    type: "node.updateA11y",
    params: { nodeId: node.id, a11y: { label: text } },
  });

  const pick = (chosen: VectorAsset) => {
    setLibrary(false);
    run(
      store,
      [
        { type: "asset.add", params: { asset: chosen } },
        props({ icon: { assetId: chosen.id, side: icon?.side ?? "start" } }),
      ],
      "Set icon",
    );
  };
  const remove = () =>
    run(
      store,
      [
        props({ icon: undefined, ...(iconOnly && { label: node.a11y?.label || "Button" }) }),
        ...(iconOnly ? [spoken("")] : []),
      ],
      "Remove icon",
    );
  const setIconOnly = (only: boolean) =>
    run(
      store,
      only
        ? [props({ label: "" }), spoken(label.trim() || asset?.name || "Button")]
        : [props({ label: node.a11y?.label || "Button" }), spoken("")],
      "Icon only",
    );

  return (
    <>
      <div className="icon-row">
        <span className="field-label">Icon</span>
        <Button aria-label={icon ? "Replace icon" : "Add icon"} onPress={() => setLibrary(true)}>
          {icon ? "Replace" : "Add"}
        </Button>
        {icon ? (
          <Button variant="ghost" aria-label="Remove icon" onPress={remove}>
            Remove
          </Button>
        ) : null}
      </div>
      {icon && !iconOnly ? (
        <Segmented<"start" | "end">
          label="Icon side"
          value={icon.side ?? "start"}
          onChange={(side) =>
            run(store, [props({ icon: { assetId: icon.assetId, side } })], "Icon side")
          }
          options={[
            { id: "start", label: "Before" },
            { id: "end", label: "After" },
          ]}
        />
      ) : null}
      {icon ? (
        <label className="check-row">
          <input
            type="checkbox"
            checked={iconOnly}
            onChange={(e) => setIconOnly(e.target.checked)}
          />
          Icon only
        </label>
      ) : null}
      {iconOnly ? (
        <DraftField
          key={`${node.id}-spoken`}
          label="Accessible name"
          value={node.a11y?.label ?? ""}
          apply={(text) => {
            if (!text.trim()) return "An icon-only button needs a name.";
            run(store, [spoken(text)], "Edit name", `label:${node.id}`);
            return null;
          }}
        />
      ) : null}
      {library ? (
        <Region name="Shapes and icons">
          <Suspense fallback={null}>
            <LibraryDialog onClose={() => setLibrary(false)} onPick={pick} />
          </Suspense>
        </Region>
      ) : null}
    </>
  );
}
