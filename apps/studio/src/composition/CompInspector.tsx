import { NameTitle } from "../editor/controls/NameTitle.tsx";
import { useComposition, useSession, useView } from "./context.tsx";
import { setOp, trimLayers } from "./edits.ts";
import { TransitionSection } from "./film/TransitionSection.tsx";
import { canTransition } from "./film/transitions.ts";
import { Animators } from "./inspector/Animators.tsx";
import { CompositionSettings } from "./inspector/CompositionSettings.tsx";
import { Effects } from "./inspector/Effects.tsx";
import { Masks } from "./inspector/Masks.tsx";
import { Line, PropLine, Section, Toggle } from "./inspector/parts.tsx";
import { TypeSection } from "./inspector/TypeSection.tsx";
import { LinkSelects } from "./LayerRow.tsx";
import { PanelTabs } from "./PanelTabs.tsx";
import { layerProps } from "./properties.ts";
import { ScenePanel } from "./scene/ScenePanel.tsx";
import { parseTimecode, timecode } from "./timeline-math.ts";

/** Everything about the picked layer, or about the composition when nothing is picked. */

function TimeInput({
  label,
  value,
  fps,
  onValue,
}: {
  label: string;
  value: number;
  fps: number;
  onValue: (t: number) => void;
}) {
  return (
    <input
      key={value}
      className="input ci-time"
      aria-label={label}
      defaultValue={timecode(value, fps)}
      autoComplete="off"
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      onBlur={(e) => {
        const t = parseTimecode(e.target.value, fps);
        e.target.value = timecode(value, fps);
        if (t !== null && Math.abs(t - value) > 1e-6) onValue(t);
      }}
    />
  );
}

export function CompInspector() {
  const session = useSession();
  const { doc, comp } = useComposition();
  const selected = useView((s) => s.layers);
  const layer = comp.layers[selected.at(-1) ?? ""];
  if (!layer) {
    return (
      <aside className="panel panel-right comp-inspector" aria-label="Inspector">
        <PanelTabs />
        <CompositionSettings comp={comp} />
      </aside>
    );
  }
  const set = (path: string, value: unknown, label: string) =>
    session.run([setOp(comp, layer.id, path, value)], label);
  const inside = layer.type === "scene";
  const seen = layer.type !== "audio";
  const visual = seen && layer.type !== "null";
  return (
    // Keyed so that another layer starts at the top.
    <aside key={layer.id} className="panel panel-right comp-inspector" aria-label="Inspector">
      <PanelTabs />
      {/* What is worked on comes first; its layer is only the window it is seen through. */}
      {layer.type === "scene" ? <ScenePanel doc={doc} comp={comp} layer={layer} /> : null}
      <Section
        label="Layer"
        title={selected.length > 1 ? `${selected.length} layers` : "Layer"}
        folded={inside}
      >
        <Line label="Name">
          <NameTitle
            label="Layer name"
            level="span"
            name={layer.name}
            action
            onRename={(name) => name && set("name", name, "Rename layer")}
          />
        </Line>
        <Line label="In / Out">
          <TimeInput
            label="Layer start"
            value={layer.start}
            fps={comp.fps}
            onValue={(t) => session.run(trimLayers(comp, [layer.id], "start", t), "Trim layer")}
          />
          <TimeInput
            label="Layer end"
            value={layer.end}
            fps={comp.fps}
            onValue={(t) => set("end", t, "Trim layer")}
          />
        </Line>
        {seen ? (
          <div className="ci-links">
            <LinkSelects layer={layer} />
          </div>
        ) : null}
        {visual ? (
          <Line label="Motion blur">
            <Toggle
              label="Motion blur"
              value={Boolean(layer.motionBlur)}
              onChange={(v) => set("motionBlur", v || undefined, "Motion blur")}
              disabled={layer.locked}
            />
          </Line>
        ) : null}
      </Section>
      {seen ? (
        <Section label="Transform" title="Transform" folded={inside}>
          {layerProps(layer)
            .filter((p) => p.group === "Transform")
            .map((p) => (
              <PropLine key={p.path} layerId={layer.id} prop={p} />
            ))}
        </Section>
      ) : null}
      <TypeSection doc={doc} comp={comp} layer={layer} />
      {canTransition(layer) ? <TransitionSection doc={doc} comp={comp} layer={layer} /> : null}
      {layer.type === "text" ? <Animators comp={comp} layer={layer} /> : null}
      {visual ? <Masks comp={comp} layer={layer} /> : null}
      {visual ? <Effects comp={comp} layer={layer} /> : null}
    </aside>
  );
}
