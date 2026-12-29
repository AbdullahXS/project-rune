/** What a page is besides its size and style: its modes, and whether it lies over other pages. */
import { isScreen, type Overlay, type RuneDocument } from "@rune/document";
import { useState } from "react";
import { workspaceOf } from "../../workspaces/registry.ts";
import { ColourField } from "../colour/ColourField.tsx";
import { PanelSection, SliderField } from "../controls/index.tsx";
import { setPrototype } from "../prototype.ts";
import { useEditor } from "../store-context.tsx";
import { NumberInput, op, SelectField, Setting, Switch, useRun } from "./bits.tsx";
import InteractionsSection from "./InteractionsSection.tsx";
import { ModeSettings } from "./ModeChoice.tsx";
import { canBeOverlay, NEW_OVERLAY, POSITIONS } from "./overlay-model.ts";

function OverlayFields({
  doc,
  pageId,
  overlay,
}: {
  doc: RuneDocument;
  pageId: string;
  overlay: Overlay;
}) {
  const run = useRun();
  const [error, setError] = useState<string | null>(null);
  const change = (patch: { [K in keyof Overlay]?: Overlay[K] | undefined }, key?: string) => {
    const next = Object.fromEntries(
      Object.entries({ ...overlay, ...patch }).filter(([, v]) => v !== undefined),
    );
    run(
      [op("page.setOverlay", { pageId, overlay: next })],
      "Change overlay",
      key && `overlay:${pageId}:${key}`,
    );
  };
  const { backdrop } = overlay;
  return (
    <>
      <Setting label="Position">
        <SelectField
          label="Position"
          value={overlay.position}
          options={POSITIONS}
          onChange={(v) => change({ position: v as Overlay["position"] })}
        />
      </Setting>
      {overlay.position === "centre" ? null : (
        <Setting label="Distance">
          <NumberInput
            label="Distance"
            value={overlay.offset ?? 0}
            min={0}
            max={500}
            onChange={(offset) => change({ offset: offset || undefined }, "offset")}
          />
        </Setting>
      )}
      {doc.pages[pageId]?.artboard ? null : (
        <Setting label="Width">
          <NumberInput
            label="Overlay width"
            value={overlay.width ?? 480}
            min={100}
            max={4000}
            onChange={(width) => change({ width: Math.round(width) }, "width")}
          />
        </Setting>
      )}
      <Setting label="Backdrop">
        <Switch
          label="Backdrop"
          isOn={backdrop !== undefined}
          onChange={(on) => change({ backdrop: on ? NEW_OVERLAY.backdrop : undefined })}
        />
      </Setting>
      {backdrop ? (
        <>
          <ColourField
            label="Backdrop colour"
            value={backdrop.color}
            onPick={(color) =>
              change({ backdrop: { ...backdrop, color: color as typeof backdrop.color } }, "colour")
            }
            onError={setError}
          />
          <SliderField
            label="Backdrop opacity"
            value={Math.round(backdrop.opacity * 100)}
            min={0}
            max={100}
            format={(v) => `${v}%`}
            onChange={(v) => change({ backdrop: { ...backdrop, opacity: v / 100 } }, "opacity")}
          />
        </>
      ) : null}
      {error ? (
        <p className="ct-error" role="alert">
          {error}
        </p>
      ) : null}
      <Setting label="Click outside">
        <span className="nf-note">Closes</span>
        <Switch
          label="Click outside closes"
          isOn={overlay.closeOutside !== false}
          onChange={(on) => change({ closeOutside: on ? undefined : false })}
        />
      </Setting>
      <Setting label="Escape">
        <span className="nf-note">Closes</span>
        <Switch
          label="Escape closes"
          isOn={overlay.closeEscape !== false}
          onChange={(on) => change({ closeEscape: on ? undefined : false })}
        />
      </Setting>
    </>
  );
}

/** Where the preview begins, and what the page does by itself. */
function PrototypeFields({ doc, pageId }: { doc: RuneDocument; pageId: string }) {
  const run = useRun();
  const isStart = doc.settings.prototype?.startPageId === pageId;
  return (
    <PanelSection id="prototype" title="Prototype">
      <Setting label="Begins here">
        <Switch
          label="Starting screen"
          isOn={isStart}
          onChange={(on) =>
            run(
              [setPrototype(doc, { startPageId: on ? pageId : undefined })],
              "Change starting screen",
            )
          }
        />
      </Setting>
    </PanelSection>
  );
}

export default function PageSettings({ pageId }: { pageId: string }) {
  const doc = useEditor((s) => s.doc);
  const run = useRun();
  const page = doc.pages[pageId];
  const root = page && doc.nodes[page.rootId];
  if (!page || !root) return null;
  // Printed matter is not clicked through, unless someone has begun to.
  const clicked =
    ["website", "app", "presentation"].includes(workspaceOf(doc).id) ||
    Boolean(doc.settings.prototype || root.interactions);
  return (
    <>
      {doc.modeGroups ? (
        <PanelSection id="modes" title="Modes">
          <ModeSettings nodes={[root]} />
        </PanelSection>
      ) : null}
      {clicked && isScreen(doc, pageId) ? <PrototypeFields doc={doc} pageId={pageId} /> : null}
      {clicked && !page.role ? <InteractionsSection node={root} /> : null}
      {canBeOverlay(doc, pageId) || page.overlay ? (
        <PanelSection id="overlay" title="Overlay">
          <Setting label="Over pages">
            <Switch
              label="Show as an overlay"
              isOn={page.overlay !== undefined}
              onChange={(on) =>
                run(
                  [op("page.setOverlay", { pageId, overlay: on ? NEW_OVERLAY : null })],
                  on ? "Make overlay" : "Make page",
                )
              }
            />
          </Setting>
          {page.overlay ? <OverlayFields doc={doc} pageId={pageId} overlay={page.overlay} /> : null}
        </PanelSection>
      ) : null}
    </>
  );
}
