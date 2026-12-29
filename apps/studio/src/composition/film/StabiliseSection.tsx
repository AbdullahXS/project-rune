import {
  type Composition,
  type LayerOf,
  type RuneDocument,
  STABILISE_LIMITS,
} from "@rune/document";
import { correction } from "@rune/motion";
import { useEffect, useRef, useState } from "react";
import { useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import { Line, Section } from "../inspector/parts.tsx";
import { NumberField } from "../ValueFields.tsx";
import { runStabilise, type StabiliseRun } from "./stabilise.ts";

/** Takes the shake out of footage. */
export function StabiliseSection({
  doc,
  comp,
  layer,
}: {
  doc: RuneDocument;
  comp: Composition;
  layer: LayerOf<"video">;
}) {
  const session = useSession();
  const [share, setShare] = useState<number | null>(null);
  const run = useRef<StabiliseRun | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another layer means another clip
  useEffect(
    () => () => {
      run.current?.stop();
      run.current = null;
    },
    [layer.id],
  );
  const asset = doc.assets[layer.props.assetId];
  if (asset?.kind !== "video") return null;
  const camera = asset.cameraPaths?.[layer.props.stabilise?.path ?? ""];
  // Without the path nothing is taken back yet; the settings wait for it.
  const stabilise = camera && layer.props.stabilise;
  const locked = Boolean(layer.locked);
  const start = () => {
    setShare(0);
    const mine = runStabilise(session, layer.id, setShare);
    run.current = mine;
    void mine.done.then((problem) => {
      if (run.current !== mine) return;
      run.current = null;
      setShare(null);
      if (problem) session.view.getState().set({ notice: problem });
    });
  };
  const stop = () => {
    run.current?.stop();
    run.current = null;
    setShare(null);
  };
  const field = (
    key: "strength" | "smoothness" | "zoom",
    label: string,
    unit: string,
    by: number,
    step: number,
  ) => {
    if (!stabilise) return null;
    const [min, max] = STABILISE_LIMITS[key];
    return (
      <Line label={label}>
        <NumberField
          label={key === "zoom" ? "Most zoom" : label}
          value={Math.round(stabilise[key] * by * 100) / 100}
          min={min * by}
          max={max * by}
          unit={unit}
          step={step}
          disabled={locked}
          onValue={(v, edit) =>
            edit.apply(
              [setOp(session.comp(), layer.id, `props.stabilise.${key}`, v / by)],
              `${layer.id}:stabilise.${key}`,
            )
          }
        />
      </Line>
    );
  };
  return (
    <Section label="Stabilise" title="Stabilise">
      {field("strength", "Strength", "%", 100, 1)}
      {field("smoothness", "Smoothing", "s", 1, 0.1)}
      {field("zoom", "Most zoom", "%", 100, 1)}
      {stabilise && camera ? (
        <Line label="Zoom">
          <output aria-label="Zoom used">
            {Math.round(
              correction(stabilise, camera, asset.storage.width, asset.storage.height).zoom * 100,
            )}
            %
          </output>
        </Line>
      ) : null}
      <Line label={share === null ? "" : `${Math.round(share * 100)}%`}>
        <button
          type="button"
          className="btn"
          disabled={locked}
          onClick={share === null ? start : stop}
        >
          {share !== null ? "Stop" : stabilise ? "Analyse again" : "Stabilise"}
        </button>
        {stabilise && share === null ? (
          <button
            type="button"
            className="btn"
            disabled={locked}
            onClick={() =>
              session.run(
                [setOp(comp, layer.id, "props.stabilise", undefined)],
                "Remove stabilising",
              )
            }
          >
            Remove
          </button>
        ) : null}
      </Line>
    </Section>
  );
}
