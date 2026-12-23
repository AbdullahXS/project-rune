import { Segmented } from "../ui/primitives.tsx";
import { useSession, useView } from "./context.tsx";
import type { ViewState } from "./view-store.ts";

export function PanelTabs() {
  const session = useSession();
  const panel = useView((s) => s.panel);
  return (
    <div className="ci-tabs">
      <Segmented<ViewState["panel"]>
        label="Panel"
        value={panel}
        onChange={(v) => session.view.getState().set({ panel: v })}
        options={[
          { id: "properties", label: "Properties" },
          { id: "presets", label: "Presets" },
        ]}
      />
    </div>
  );
}
