import { FileInput, X } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Tab, TabList, TabPanel, Tabs } from "react-aria-components";
import { useEnabled } from "../../engine/settings.ts";
import { IconButton } from "../../ui/primitives.tsx";
import { ColorsSection } from "./ColorsSection.tsx";
import { ImportTokens } from "./ImportTokens.tsx";
import { ErrorLine } from "./inputs.tsx";
import { KitsSection } from "./KitsSection.tsx";
import { PresetsSection } from "./PresetsSection.tsx";
import { type ReadFiles, readTokenFiles, TokenFileError } from "./read-tokens.ts";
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

/** Opens files of design tokens and shows what they change before anything does. */
function useTokenFiles() {
  const [read, setRead] = useState<ReadFiles | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const choose = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.multiple = true;
    input.onchange = async () => {
      const files = [...(input.files ?? [])];
      if (!files.length) return;
      setProblem(null);
      try {
        if (files.reduce((n, f) => n + f.size, 0) > 8 * 1024 * 1024) {
          throw new TokenFileError("These files are larger than 8 MB.");
        }
        const texts = await Promise.all(
          files.map(async (f) => ({ name: f.name, text: await f.text() })),
        );
        setRead(readTokenFiles(texts));
      } catch (e) {
        setProblem(e instanceof TokenFileError ? e.message : "This file could not be read.");
      }
    };
    input.click();
  };
  return { read, problem, choose, close: () => setRead(null) };
}

/**
 * The design-system editor. A non-modal drawer over the left panel: the canvas stays visible and
 * updates live while tokens change.
 */
export function DnaDrawer({ onClose }: { onClose: () => void }) {
  // Styles goes when it is switched off in Settings.
  const tabs = useEnabled(TABS);
  const tokens = useTokenFiles();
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
        <IconButton icon={FileInput} label="Import design tokens" onPress={tokens.choose} />
        <IconButton icon={X} label="Close design system" onPress={onClose} />
      </header>
      <ErrorLine message={tokens.problem} />
      {tokens.read ? <ImportTokens read={tokens.read} onClose={tokens.close} /> : null}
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
