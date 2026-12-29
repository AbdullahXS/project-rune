import { lazy, Suspense, useEffect, useState } from "react";
import { Switch } from "react-aria-components";
import { entriesOf } from "../entries/index.ts";
import { updates, useUpdates } from "../features/updates.ts";
import { getPlatform } from "../platform/index.ts";
import { AppearanceSettings } from "../ui/AppearanceSettings.tsx";
import { Button, Dialog, Segmented } from "../ui/primitives.tsx";
import { Region } from "./Region.tsx";
import {
  type Effects,
  type ModuleId,
  setEffects,
  setModule,
  useEngineSettings,
} from "./settings.ts";
import "./settings.css";

const AiSetup = lazy(() => import("../ai-online/Setup.tsx"));

const TOOLS: { id: ModuleId; label: string }[] = [
  { id: "quality", label: "Quality checks" },
  { id: "generate", label: "Generate" },
  { id: "styles", label: "Styles" },
];

function Updates({ current }: { current: () => Promise<string> }) {
  const { auto, step, version, percent } = useUpdates();
  const byHand = getPlatform().updates?.byHand;
  const [now, setNow] = useState("");
  useEffect(() => void current().then(setNow, () => {}), [current]);
  const said = {
    idle: "",
    looking: "Checking",
    current: "Up to date",
    found: "",
    fetching: `${percent}%`,
    failed: version ? "The update failed" : "Could not check",
  }[step];
  return (
    <>
      <div className="settings-row">
        <span>Rune {now}</span>
        <span className="settings-update">
          <span role="status">{said}</span>
          <Button
            isDisabled={step === "looking" || step === "fetching"}
            onPress={() => void (version ? updates.install() : updates.look())}
          >
            {version ? `${byHand ? "Get" : "Update to"} ${version}` : "Check for updates"}
          </Button>
        </span>
      </div>
      <Switch className="settings-row switch-row" isSelected={auto} onChange={updates.setAuto}>
        <span>Check when Rune starts</span>
        <span className="switch" aria-hidden />
      </Switch>
    </>
  );
}

export function Settings({ onClose }: { onClose: () => void }) {
  const { effects, off, onlineAi } = useEngineSettings();
  const [ai, setAi] = useState(false);
  const installed = getPlatform().updates;
  if (ai) {
    return (
      <Suspense>
        <AiSetup onClose={() => setAi(false)} />
      </Suspense>
    );
  }
  return (
    <Dialog title="Settings" isOpen onOpenChange={(open) => !open && onClose()}>
      <div className="settings">
        <AppearanceSettings />
        <h3>Engine</h3>
        <div className="settings-row">
          <span>Effects</span>
          <Segmented<Effects>
            label="Effects"
            value={effects}
            onChange={setEffects}
            options={[
              { id: "auto", label: "Automatic" },
              { id: "full", label: "Full" },
              { id: "reduced", label: "Reduced" },
            ]}
          />
        </div>
        {TOOLS.map(({ id, label }) => (
          <Switch
            key={id}
            className="settings-row switch-row"
            isSelected={!off.includes(id)}
            onChange={(on) => setModule(id, on)}
          >
            <span>{label}</span>
            <span className="switch" aria-hidden />
          </Switch>
        ))}
        <div className="settings-row">
          <span>Online AI</span>
          <Button onPress={() => setAi(true)}>{onlineAi ? "On" : "Set up"}</Button>
        </div>
        {installed ? <Updates current={installed.current} /> : null}
        {entriesOf("settings").map(({ id, title, Component }) => (
          <section key={id} aria-label={title}>
            <h3>{title}</h3>
            <Region name={title}>
              <Suspense fallback={null}>
                <Component onClose={onClose} />
              </Suspense>
            </Region>
          </section>
        ))}
      </div>
      <div className="dialog-actions">
        <Button variant="primary" onPress={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}
