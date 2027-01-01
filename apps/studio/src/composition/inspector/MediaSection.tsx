import type { Composition, LayerOf, RuneDocument } from "@rune/document";
import { useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import { HdrLine } from "../film/HdrLine.tsx";
import { ProxyLine } from "../film/ProxyLine.tsx";
import { SoundFxSection } from "../film/SoundFx.tsx";
import { SpeedSection } from "../film/SpeedSection.tsx";
import { StabiliseSection } from "../film/StabiliseSection.tsx";
import { TrackSection } from "../film/TrackSection.tsx";
import { layerProps } from "../properties.ts";
import { NumberField } from "../ValueFields.tsx";
import { Line, PropLine, Section, Select, Toggle } from "./parts.tsx";

/** Footage and sound: which part of the file plays, how fast and how loud. */
export function MediaSection({
  doc,
  comp,
  layer,
}: {
  doc: RuneDocument;
  comp: Composition;
  layer: LayerOf<"video"> | LayerOf<"audio">;
}) {
  const session = useSession();
  const { props } = layer;
  const asset = doc.assets[props.assetId];
  const heard = asset?.kind === "audio" || (asset?.kind === "video" && asset.storage.hasAudio);
  const set = (path: string, value: unknown, label: string) =>
    session.run([setOp(comp, layer.id, path, value)], label);
  const seconds = (key: "offset" | "fadeIn" | "fadeOut", label: string, name: string) => (
    <Line label={label}>
      <NumberField
        label={name}
        value={props[key]}
        min={0}
        max={key === "offset" ? 360000 : 3600}
        unit="s"
        step={0.1}
        onValue={(v, edit) =>
          edit.apply([setOp(comp, layer.id, `props.${key}`, v)], `${layer.id}:${key}`)
        }
      />
    </Line>
  );
  const levels = layerProps(layer).filter((p) => p.group === "Sound");
  return (
    <>
      <Section label="Source" title="Source">
        <Select
          label={layer.type === "video" ? "Footage" : "Sound"}
          value={props.assetId}
          options={Object.values(doc.assets)
            .filter((a) => a.kind === layer.type)
            .map((a) => [a.id, a.name] as const)}
          onChange={(id) =>
            session.run(
              [
                setOp(comp, layer.id, "props.assetId", id),
                // The shake was measured on the old file.
                ...(layer.type === "video" && layer.props.stabilise
                  ? [setOp(comp, layer.id, "props.stabilise", undefined)]
                  : []),
              ],
              "Replace source",
            )
          }
          disabled={layer.locked}
        />
        {layer.type === "video" ? (
          <>
            <HdrLine doc={doc} assetId={props.assetId} />
            <ProxyLine doc={doc} assetId={props.assetId} />
          </>
        ) : null}
        {props.time ? null : seconds("offset", "From", "Start in the file")}
        <Line label="Loop">
          <Toggle
            label="Loop"
            value={Boolean(props.loop)}
            onChange={(v) => set("props.loop", v || undefined, "Loop")}
            disabled={Boolean(layer.locked || props.time)}
          />
        </Line>
      </Section>
      <SpeedSection doc={doc} layer={layer} heard={heard} />
      {heard ? (
        <Section label="Sound" title="Sound">
          {levels.map((prop) => (
            <PropLine key={prop.path} layerId={layer.id} prop={prop} />
          ))}
          {seconds("fadeIn", "Fade in", "Fade in")}
          {seconds("fadeOut", "Fade out", "Fade out")}
          <Line label="Mute">
            <Toggle
              label="Mute"
              value={Boolean(props.muted)}
              onChange={(v) => set("props.muted", v || undefined, "Mute")}
              disabled={layer.locked}
            />
          </Line>
        </Section>
      ) : null}
      {layer.type === "video" ? (
        <>
          <StabiliseSection doc={doc} comp={comp} layer={layer} />
          <TrackSection doc={doc} comp={comp} layer={layer} />
        </>
      ) : null}
      {heard ? <SoundFxSection comp={comp} layer={layer} /> : null}
    </>
  );
}
