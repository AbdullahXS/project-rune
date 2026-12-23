import { Palette } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Tab, TabList, TabPanel, Tabs } from "react-aria-components";
import { Region } from "../engine/Region.tsx";
import { Button } from "../ui/primitives.tsx";
import { LayerTree } from "./layers/LayerTree.tsx";
import { PagesPanel } from "./pages/PagesPanel.tsx";
import { useEditor } from "./store-context.tsx";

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
  const [showLayers, setShowLayers] = useState(false);
  const [dnaOpen, setDnaOpen] = useState(false);
  const layersVisible = mode === "advanced" || artboard || showLayers;
  return (
    <aside className="panel panel-left" aria-label="Pages and layers">
      <section className="panel-section">
        <button
          type="button"
          className="list-item"
          onClick={() => setDnaOpen((v) => !v)}
          aria-expanded={dnaOpen}
        >
          <Palette size={14} className="tree-icon" aria-hidden /> Design system
        </button>
        {dnaOpen ? (
          <Suspense fallback={<p className="hint">Loading…</p>}>
            <Region name="Design system">
              <DnaDrawer onClose={() => setDnaOpen(false)} />
            </Region>
          </Suspense>
        ) : null}
      </section>
      <PagesPanel />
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
        <TabPanel id="layers" className="panel-section tab-panel">
          {mode === "guided" && !artboard ? (
            <Button
              variant="ghost"
              onPress={() => setShowLayers((v) => !v)}
              aria-expanded={showLayers}
            >
              {showLayers ? "Hide layers" : "Show layers"}
            </Button>
          ) : null}
          {layersVisible ? <LayerTree /> : null}
        </TabPanel>
        <TabPanel id="assets" className="panel-section tab-panel">
          <Suspense fallback={<p className="hint">Loading…</p>}>
            <Region name="Assets">
              <AssetsPanel />
            </Region>
          </Suspense>
        </TabPanel>
        <TabPanel id="components" className="panel-section tab-panel">
          <Suspense fallback={<p className="hint">Loading…</p>}>
            <Region name="Components">
              <ComponentsPanel />
            </Region>
          </Suspense>
        </TabPanel>
      </Tabs>
    </aside>
  );
}
