import { Switch } from "react-aria-components";
import { Button, Dialog, Segmented } from "../ui/primitives.tsx";
import {
  type Effects,
  type ModuleId,
  setEffects,
  setModule,
  useEngineSettings,
} from "./settings.ts";
import "./settings.css";

const TOOLS: { id: ModuleId; label: string }[] = [
  { id: "quality", label: "Quality checks" },
  { id: "generate", label: "Generate" },
  { id: "styles", label: "Styles" },
];

export function Settings({ onClose }: { onClose: () => void }) {
  const { effects, off } = useEngineSettings();
  return (
    <Dialog title="Settings" isOpen onOpenChange={(open) => !open && onClose()}>
      <div className="settings">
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
      </div>
      <div className="dialog-actions">
        <Button variant="primary" onPress={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}
