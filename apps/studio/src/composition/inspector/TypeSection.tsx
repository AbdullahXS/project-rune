import {
  type Composition,
  compositionReaches,
  type Layer,
  type RuneDocument,
} from "@rune/document";
import { useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import { CaptionsSection } from "../film/CaptionsSection.tsx";
import { FluidSection } from "../simulation/FluidSection.tsx";
import { ParticlesSection } from "../simulation/ParticlesSection.tsx";
import { NumberField, type useEdit } from "../ValueFields.tsx";
import { MediaSection } from "./MediaSection.tsx";
import { Line, Section, Select } from "./parts.tsx";
import { ShapeSection } from "./ShapeSection.tsx";
import { TextSection } from "./TextSection.tsx";

type Edit = ReturnType<typeof useEdit>;

/** What only this kind of layer has. */
export function TypeSection({
  doc,
  comp,
  layer,
}: {
  doc: RuneDocument;
  comp: Composition;
  layer: Layer;
}) {
  const session = useSession();
  const set = (path: string, value: unknown, label: string) =>
    session.run([setOp(comp, layer.id, path, value)], label);

  if (layer.type === "shape") return <ShapeSection comp={comp} layer={layer} />;
  if (layer.type === "text") return <TextSection doc={doc} comp={comp} layer={layer} />;
  if (layer.type === "captions") return <CaptionsSection doc={doc} comp={comp} layer={layer} />;
  if (layer.type === "particles") return <ParticlesSection doc={doc} comp={comp} layer={layer} />;
  if (layer.type === "fluid") return <FluidSection comp={comp} layer={layer} />;
  if (layer.type === "video" || layer.type === "audio") {
    return <MediaSection doc={doc} comp={comp} layer={layer} />;
  }
  if (layer.type === "image" || layer.type === "vector") {
    const kind = layer.type;
    return (
      <Section label="Source" title="Source">
        <Select
          label={kind === "image" ? "Picture" : "Drawing"}
          value={layer.props.assetId}
          options={Object.values(doc.assets)
            .filter((a) => a.kind === kind)
            .map((a) => [a.id, a.name] as const)}
          onChange={(id) => set("props.assetId", id, "Replace source")}
          disabled={layer.locked}
        />
      </Section>
    );
  }
  if (layer.type === "scene") {
    const number = (key: "width" | "height" | "offset" | "speed", v: number, edit: Edit) =>
      edit.apply([setOp(comp, layer.id, `props.${key}`, v)], `${layer.id}:${key}`);
    return (
      <Section label="3D view" title="3D view" folded>
        <Line label="Size">
          <span className="num-pair">
            {(["width", "height"] as const).map((key) => (
              <NumberField
                key={key}
                label={`View ${key}`}
                value={layer.props[key]}
                min={16}
                max={16384}
                disabled={Boolean(layer.locked)}
                onValue={(v, edit) => number(key, Math.round(v), edit)}
              />
            ))}
          </span>
        </Line>
        <Line label="Offset">
          <NumberField
            label="Time offset"
            value={layer.props.offset}
            min={-3600}
            max={36000}
            unit="s"
            step={0.1}
            disabled={Boolean(layer.locked)}
            onValue={(v, edit) => number("offset", v, edit)}
          />
        </Line>
        <Line label="Speed">
          <NumberField
            label="Speed"
            value={layer.props.speed}
            min={0.01}
            max={100}
            scale={100}
            unit="%"
            disabled={Boolean(layer.locked)}
            onValue={(v, edit) => number("speed", v, edit)}
          />
        </Line>
      </Section>
    );
  }
  if (layer.type === "comp") {
    const others = Object.values(doc.compositions ?? {}).filter(
      (c) => !compositionReaches(doc, c.id, comp.id),
    );
    return (
      <Section label="Source" title="Source">
        <Select
          label="Composition"
          value={layer.props.compId}
          options={others.map((c) => [c.id, c.name] as const)}
          onChange={(id) => set("props.compId", id, "Replace source")}
          disabled={layer.locked}
        />
        <Line label="Offset">
          <NumberField
            label="Time offset"
            value={layer.props.offset}
            min={-3600}
            max={36000}
            unit="s"
            step={0.1}
            onValue={(v, edit) =>
              edit.apply([setOp(comp, layer.id, "props.offset", v)], `${layer.id}:offset`)
            }
          />
        </Line>
        <Line label="Speed">
          <NumberField
            label="Speed"
            value={layer.props.speed}
            min={0.01}
            max={100}
            scale={100}
            unit="%"
            onValue={(v, edit) =>
              edit.apply([setOp(comp, layer.id, "props.speed", v)], `${layer.id}:speed`)
            }
          />
        </Line>
      </Section>
    );
  }
  return null;
}
