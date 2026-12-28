/** The sizes of a design: the set, the exceptions of one size, and exporting them all. */
import { sizeSet } from "@rune/document";
import { SIZE_GROUPS, SIZE_PRESETS } from "@rune/patterns/sizes";
import { Download, Link2Off, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { getBridge } from "../bridge.ts";
import { ExportDialog } from "../export/ExportDialog.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { addSizes, detachSize, exceptionRows, resetSize } from "./size-commands.ts";
import "../inspector/rules.css";

/** The values of a size that no longer follow its master, each with its way back. */
export function Exceptions({ pageId, nodeId }: { pageId: string; nodeId?: string }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const rows = exceptionRows(doc, pageId, nodeId);
  if (rows.length === 0) return null;
  return (
    <ul className="size-rows" aria-label="Exceptions">
      {rows.map((row) => (
        <li key={row.id}>
          <span>{nodeId ? row.what : `${row.element} · ${row.what}`}</span>
          <IconButton
            icon={RotateCcw}
            label={`Reset ${row.what.toLowerCase()} of ${row.element}`}
            onPress={() => resetSize(store, pageId, row.reset)}
          />
        </li>
      ))}
    </ul>
  );
}

export function SizesSection({ pageId }: { pageId: string }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const [exporting, setExporting] = useState(false);
  const page = doc.pages[pageId];
  if (!page?.artboard) return null;
  const master = page.size?.of ?? pageId;
  const set = sizeSet(doc, pageId);
  const add = (value: string) => {
    const group = SIZE_GROUPS.find((g) => `group:${g.id}` === value);
    const sizes = group ? group.presets : SIZE_PRESETS.filter((p) => p.id === value);
    const have = new Set(set.map((id) => JSON.stringify(doc.pages[id]!.artboard)));
    addSizes(
      store,
      getBridge(store)?.frames() ?? new Map(),
      master,
      sizes.filter((s) => !have.has(JSON.stringify({ width: s.width, height: s.height }))),
    );
  };
  const open = (id: string) => {
    store.getState().setActivePage(id);
    store.getState().selectFrames([id]);
  };

  return (
    <fieldset className="panel-section" aria-label="Sizes">
      <h3 className="field-label">Sizes</h3>
      {set.length > 1 ? (
        <ul className="size-rows">
          {set.map((id) => {
            const p = doc.pages[id]!;
            return (
              <li key={id}>
                <Button
                  variant="ghost"
                  aria-current={id === pageId ? "page" : undefined}
                  onPress={() => open(id)}
                >
                  {p.name}
                </Button>
                <span className="muted">
                  {id === master ? "Master · " : ""}
                  {p.artboard!.width} × {p.artboard!.height}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      <select
        className="input"
        aria-label="Add size"
        value=""
        onChange={(e) => add(e.target.value)}
      >
        <option value="" disabled>
          Add size
        </option>
        {SIZE_GROUPS.map((g) => (
          <optgroup key={g.id} label={g.label}>
            <option value={`group:${g.id}`}>All of {g.label}</option>
            {g.presets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label} ({s.width} × {s.height})
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {page.size ? (
        <>
          <Exceptions pageId={pageId} />
          <div className="fi-actions">
            {page.size.own || page.size.removed ? (
              <Button onPress={() => resetSize(store, pageId)}>
                <RotateCcw size={16} strokeWidth={1.5} aria-hidden /> Reset all
              </Button>
            ) : null}
            <Button onPress={() => detachSize(store, pageId)}>
              <Link2Off size={16} strokeWidth={1.5} aria-hidden /> Stop following
            </Button>
          </div>
        </>
      ) : null}
      {set.length > 1 ? (
        <Button onPress={() => setExporting(true)}>
          <Download size={16} strokeWidth={1.5} aria-hidden /> Export all sizes
        </Button>
      ) : null}
      {exporting ? <ExportDialog pages={set} onClose={() => setExporting(false)} /> : null}
    </fieldset>
  );
}
