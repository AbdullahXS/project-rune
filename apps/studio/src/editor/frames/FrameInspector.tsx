/** The selected frame's size, position and device — or the device the frame tool will place. */

import { getSize, SIZE_GROUPS, SIZE_PRESETS } from "@rune/patterns/sizes";
import {
  Columns3,
  Copy,
  Frame,
  Laptop,
  Monitor,
  RotateCcw,
  Scaling,
  Shuffle,
  Smartphone,
  Tablet,
  Trash2,
  Watch,
} from "lucide-react";
import { Fragment } from "react";
import { Region } from "../../engine/Region.tsx";
import { useEngineSettings } from "../../engine/settings.ts";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { getBridge } from "../bridge.ts";
import { run } from "../commands.ts";
import { NameTitle } from "../controls/NameTitle.tsx";
import { PageLayout, PageSettings } from "../extensions.ts";
import { openDesignDialog } from "../generate/state.ts";
import { gridFor } from "../geometry/measure.ts";
import { DraftField } from "../inspector/DraftField.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import {
  deleteFrames,
  duplicateFrames,
  moveFrames,
  renameFrame,
  resizeFrame,
} from "./frame-commands.ts";
import { DEVICES, sizeNamed } from "./layout.ts";
import { SizesSection } from "./SizesSection.tsx";

const ICONS = { phone: Smartphone, tablet: Tablet, laptop: Laptop, desktop: Monitor, watch: Watch };

const GRID_FIELDS = [
  ["columns", "Columns"],
  ["gutter", "Gutter"],
  ["margin", "Margin"],
] as const;

export function FrameInspector() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const frames = useEditor((s) => s.frames);
  const tool = useEditor((s) => s.tool);
  const device = useEditor((s) => s.device);
  const id = frames.length === 1 ? frames[0]! : null;
  const page = id ? doc.pages[id] : undefined;
  const layout = () => getBridge(store)?.frames() ?? new Map();
  const rect = id ? layout().get(id) : undefined;
  const designing = !useEngineSettings().off.includes("generate");
  const gridShown = useEditor((s) => s.layoutGrid);
  const placing = tool === "frame" && frames.length === 0;

  const number = (label: string, value: number, apply: (n: number) => boolean | void) => (
    <DraftField
      key={`${id}-${label}-${value}`}
      label={label}
      value={String(Math.round(value))}
      apply={(text) => {
        if (!/^-?\d+$/.test(text.trim())) return "Whole numbers only.";
        return apply(Number(text)) === false ? "That value is out of range." : null;
      }}
    />
  );

  return (
    <aside className="panel panel-right" aria-label="Inspector">
      <section className="panel-section fi">
        <h2 className="fi-title" data-hue="arrange">
          <Frame size={16} strokeWidth={1.5} className="ct-mark" aria-hidden />
          {placing ? "New frame" : frames.length > 1 ? `${frames.length} frames` : "Frame"}
        </h2>
        {page && id && rect ? (
          <>
            <div className="nt-row">
              <NameTitle
                key={id}
                label="Name"
                level="h3"
                name={page.name}
                action
                onRename={(name) => name && renameFrame(store, id, name)}
              />
            </div>
            <div className="frame-fields">
              {number("X", rect.x, (x) =>
                moveFrames(store, layout(), new Map([[id, { x, y: rect.y }]]), `frame-x:${id}`),
              )}
              {number("Y", rect.y, (y) =>
                moveFrames(store, layout(), new Map([[id, { x: rect.x, y }]]), `frame-y:${id}`),
              )}
              {page.artboard
                ? number("Width", rect.w, (w) =>
                    resizeFrame(store, id, { w, h: rect.h }, `frame-w:${id}`),
                  )
                : null}
              {page.artboard
                ? number("Height", rect.h, (h) =>
                    resizeFrame(store, id, { w: rect.w, h }, `frame-h:${id}`),
                  )
                : null}
            </div>
          </>
        ) : null}
        {placing || page?.artboard ? (
          <fieldset className="device-grid">
            <legend className="field-label">Size</legend>
            {DEVICES.map((d) => {
              const Icon = ICONS[d.id];
              const current = placing
                ? device === d.id
                : rect?.w === d.width && rect?.h === d.height;
              return (
                <button
                  key={d.id}
                  type="button"
                  className="device"
                  aria-pressed={current}
                  onClick={() => {
                    store.getState().setDevice(d.id);
                    if (!placing && id) resizeFrame(store, id, { w: d.width, h: d.height });
                  }}
                >
                  <Icon size={16} strokeWidth={1.5} aria-hidden />
                  <span>{d.label}</span>
                  <span className="muted">
                    {d.width} × {d.height}
                  </span>
                </button>
              );
            })}
            <select
              className="input device-more"
              aria-label="More sizes"
              value={
                (placing
                  ? getSize(device)
                  : SIZE_PRESETS.find((s) => s.width === rect?.w && s.height === rect?.h)
                )?.id ?? ""
              }
              onChange={(e) => {
                const size = sizeNamed(e.target.value);
                store.getState().setDevice(size.id);
                if (!placing && id) resizeFrame(store, id, { w: size.width, h: size.height });
              }}
            >
              <option value="" disabled>
                More sizes
              </option>
              {SIZE_GROUPS.map((g) => (
                <optgroup key={g.id} label={g.label}>
                  {g.presets.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} ({s.width} × {s.height})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </fieldset>
        ) : null}
        {page && id && rect ? (
          <fieldset className="frame-grid">
            <legend className="field-label">Layout grid</legend>
            <div className="fi-actions">
              <Button aria-pressed={gridShown} onPress={() => store.getState().toggleLayoutGrid()}>
                <Columns3 size={16} strokeWidth={1.5} aria-hidden /> {gridShown ? "Hide" : "Show"}
              </Button>
              {page.grid ? (
                <IconButton
                  icon={RotateCcw}
                  label="Reset layout grid"
                  onPress={() =>
                    run(
                      store,
                      [{ type: "page.update", params: { pageId: id, grid: null } }],
                      "Reset layout grid",
                    )
                  }
                />
              ) : null}
            </div>
            {gridShown ? (
              <div className="frame-fields">
                {GRID_FIELDS.map(([key, label]) => {
                  const grid = page.grid ?? gridFor(rect.w);
                  return (
                    <Fragment key={key}>
                      {number(label, grid[key], (value) =>
                        run(
                          store,
                          [
                            {
                              type: "page.update",
                              params: { pageId: id, grid: { ...grid, [key]: value } },
                            },
                          ],
                          "Change layout grid",
                          `grid-${key}:${id}`,
                        ),
                      )}
                    </Fragment>
                  );
                })}
              </div>
            ) : null}
          </fieldset>
        ) : null}
        {designing && id && page ? (
          <div className="fi-actions">
            <Button onPress={() => openDesignDialog({ kind: "versions", pageId: id })}>
              <Shuffle size={16} strokeWidth={1.5} aria-hidden /> Other versions
            </Button>
            {page.artboard ? (
              <Button onPress={() => openDesignDialog({ kind: "size", pageId: id })}>
                <Scaling size={16} strokeWidth={1.5} aria-hidden /> Other size
              </Button>
            ) : null}
          </div>
        ) : null}
        {frames.length > 0 ? (
          <div className="fi-actions">
            <Button onPress={() => duplicateFrames(store, layout(), frames)}>
              <Copy size={16} strokeWidth={1.5} aria-hidden /> Duplicate
            </Button>
            <Button onPress={() => deleteFrames(store, layout(), frames)}>
              <Trash2 size={16} strokeWidth={1.5} aria-hidden /> Delete
            </Button>
          </div>
        ) : null}
      </section>
      {id && page?.artboard ? <SizesSection key={`sizes-${id}`} pageId={id} /> : null}
      {page && id ? (
        <Region key={id} name="page">
          <PageSettings pageId={id} />
        </Region>
      ) : null}
      {frames.length > 0 ? <PageLayout pageIds={frames} /> : null}
    </aside>
  );
}
