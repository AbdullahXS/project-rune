import { lazy, Suspense, useState } from "react";
import { Tab, TabList, TabPanel, Tabs } from "react-aria-components";
import { Region } from "../engine/Region.tsx";
import { Segmented } from "../ui/primitives.tsx";
import { LayerTree } from "./layers/LayerTree.tsx";
import { SectionOutline } from "./layers/SectionOutline.tsx";
import { PagesPanel } from "./pages/PagesPanel.tsx";
import { SystemBar } from "./panels/SystemBar.tsx";
import { useEditor } from "./store-context.tsx";
import "./panels/panels.css";

const CompositionsPanel = lazy(() =>
  import("../composition/CompositionsPanel.tsx").then((m) => ({ default: m.CompositionsPanel })),
);
const DnaDrawer = lazy(() => import("./dna/DnaDrawer.tsx").then((m) => ({ default: m.DnaDrawer })));
const AssetsPanel = lazy(() =>
  import("./assets/AssetsPanel.tsx").then((m) => ({ default: m.AssetsPanel })),
);
const ComponentsPanel = lazy(() =>
  import("./components/ComponentsPanel.tsx").then((m) => ({ default: m.ComponentsPanel })),
);

export function LeftPanel() {
  const mode = useEditor((s) => s.mode);
  const artboard = useEditor((s) => Boolean(s.doc.pages[s.activePageId]?.artboard));
  const [allLayers, setAllLayers] = useState(false);
  const [dnaOpen, setDnaOpen] = useState(false);
  // A composition lists its layers in its timeline and adds pictures from "Add".
  const composing = useEditor((s) => Boolean(s.compositionId));
  // A page of sections is easier to read as pictures; free artboards have no sections.
  const outline = mode === "guided" && !artboard;
  return (
    <aside className="panel panel-left" aria-label="Pages and layers">
      <PagesPanel />
      <Suspense fallback={null}>
        <Region name="Compositions">
          <CompositionsPanel />
        </Region>
      </Suspense>
      {composing ? null : (
        <Tabs className="panel-tabs">
          <TabList aria-label="Library" className="tab-list">
            <Tab id="layers" className="tab">
              Layers
            </Tab>
            <Tab id="assets" className="tab">
              Assets
            </Tab>
            <Tab id="components" className="tab">
              Components
            </Tab>
          </TabList>
          <TabPanel id="layers" className="tab-panel">
            {outline ? (
              <Segmented
                label="Layers shown"
                value={allLayers ? "all" : "sections"}
                onChange={(v) => setAllLayers(v === "all")}
                options={[
                  { id: "sections", label: "Sections" },
                  { id: "all", label: "Everything" },
                ]}
              />
            ) : null}
            {outline && !allLayers ? (
              <SectionOutline
                onRename={() => document.querySelector<HTMLInputElement>(".eh-name")?.focus()}
              />
            ) : (
              <LayerTree />
            )}
          </TabPanel>
          <TabPanel id="assets" className="tab-panel">
            <Suspense fallback={<p className="hint">Loading…</p>}>
              <Region name="Assets">
                <AssetsPanel />
              </Region>
            </Suspense>
          </TabPanel>
          <TabPanel id="components" className="tab-panel">
            <Suspense fallback={<p className="hint">Loading…</p>}>
              <Region name="Components">
                <ComponentsPanel />
              </Region>
            </Suspense>
          </TabPanel>
        </Tabs>
      )}
      <SystemBar open={dnaOpen} onToggle={() => setDnaOpen((v) => !v)} />
      {dnaOpen ? (
        <Suspense fallback={null}>
          <Region name="Design system">
            <DnaDrawer onClose={() => setDnaOpen(false)} />
          </Region>
        </Suspense>
      ) : null}
    </aside>
  );
}
