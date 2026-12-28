import { X } from "lucide-react";
import { lazy, Suspense } from "react";
import { Tab, TabList, TabPanel, Tabs } from "react-aria-components";
import { useEnabled } from "../../engine/settings.ts";
import { IconButton } from "../../ui/primitives.tsx";
import { ColorsSection } from "./ColorsSection.tsx";
import { KitsSection } from "./KitsSection.tsx";
import { PresetsSection } from "./PresetsSection.tsx";
import { ScalesSection } from "./ScalesSection.tsx";
import { TypographySection } from "./TypographySection.tsx";
import "./dna.css";

const ModesTab = lazy(() => import("../interface/ModesTab.tsx"));
const VariablesTab = lazy(() => import("../interface/VariablesTab.tsx"));
const StylesTab = lazy(() => import("../generate/StylesTab.tsx"));

const TABS = [
  { id: "colours", label: "Colours", panel: <ColorsSection /> },
  { id: "type", label: "Typography", panel: <TypographySection /> },
  { id: "scales", label: "Scales", panel: <ScalesSection /> },
  {
    id: "modes",
    label: "Modes",
    panel: (
      <Suspense fallback={<p className="hint">Loading…</p>}>
        <ModesTab />
      </Suspense>
    ),
  },
  {
    id: "variables",
    label: "Variables",
    panel: (
      <Suspense fallback={<p className="hint">Loading…</p>}>
        <VariablesTab />
      </Suspense>
    ),
  },
  { id: "presets", label: "Presets", panel: <PresetsSection /> },
  { id: "kits", label: "Brand kits", panel: <KitsSection /> },
  {
    id: "styles",
    label: "Styles",
    panel: (
      <Suspense fallback={<p className="hint">Loading…</p>}>
        <StylesTab />
      </Suspense>
    ),
  },
];

/**
 * The design-system editor. A non-modal drawer over the left panel: the canvas stays visible and
 * updates live while tokens change.
 */
export function DnaDrawer({ onClose }: { onClose: () => void }) {
  // Styles goes when it is switched off in Settings.
  const tabs = useEnabled(TABS);
  return (
    <aside
      className="dna"
      aria-label="Design system"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onClose();
      }}
    >
      <header className="dna-head">
        <h2>Design system</h2>
        <IconButton icon={X} label="Close design system" onPress={onClose} />
      </header>
      <Tabs className="dna-tabs">
        <TabList className="dna-tablist" aria-label="Design system sections">
          {tabs.map((t) => (
            <Tab key={t.id} id={t.id} className="dna-tab">
              {t.label}
            </Tab>
          ))}
        </TabList>
        {tabs.map((t) => (
          <TabPanel key={t.id} id={t.id} className="dna-panel">
            {t.panel}
          </TabPanel>
        ))}
      </Tabs>
    </aside>
  );
}
