import type { RuneDocument } from "@rune/document";
import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { importSceneFile, LIGHT_ACCEPT } from "../../features/assets/scene-import.ts";
import { IconButton } from "../../ui/primitives.tsx";
import { useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import { Line, Section, Toggle } from "../inspector/parts.tsx";
import { ColorField } from "../ValueFields.tsx";
import { assetOps } from "./build.ts";
import { Rows, type SceneContext, valuesUnder } from "./fields.tsx";

const PRESETS = [
  ["soft", "Soft studio"],
  ["contrast", "Contrast studio"],
  ["rim", "Rim light"],
  ["daylight", "Daylight"],
] as const;

const AT = "scene/-/";

/** Light from all around, the background and the floor. */
export function EnvironmentSection({
  doc,
  comp,
  layer,
  scene,
}: SceneContext & { doc: RuneDocument }) {
  const session = useSession();
  const file = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const disabled = Boolean(layer.locked);
  const values = valuesUnder(layer, AT, disabled);
  const op = (path: string, value: unknown) => setOp(comp, layer.id, AT + path, value);
  const set = (path: string, value: unknown, label: string) =>
    session.run([op(path, value)], label);
  const { source } = scene.environment;
  const value =
    source.kind === "studio" ? source.preset : source.kind === "asset" ? source.assetId : "";

  const choose = (v: string) => {
    const preset = PRESETS.find(([p]) => p === v)?.[0];
    set(
      "environment.source",
      preset ? { kind: "studio", preset } : v ? { kind: "asset", assetId: v } : { kind: "none" },
      "Environment",
    );
  };
  const onFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await importSceneFile(chosen);
      if (!result.ok) return setProblem(result.message);
      if (result.asset.kind !== "environment") return setProblem(`${chosen.name}: is a model.`);
      const refused = session.run(
        [
          ...assetOps(session.editor.getState().doc, result.asset),
          op("environment.source", { kind: "asset", assetId: result.asset.id }),
        ],
        "Environment",
      );
      setProblem(refused);
    } catch (error) {
      setProblem(reportError(error, "import environment").message);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  };

  return (
    <Section label="Environment" title="Environment">
      <Line label="Light">
        <select
          className="input"
          aria-label="Environment light"
          value={value}
          disabled={disabled}
          onChange={(e) => choose(e.target.value)}
        >
          {PRESETS.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
          {Object.values(doc.assets)
            .filter((a) => a.kind === "environment")
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          <option value="">None</option>
        </select>
        <input
          ref={file}
          type="file"
          hidden
          aria-label="HDRI file"
          accept={LIGHT_ACCEPT.join(",")}
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        <IconButton
          icon={Upload}
          label="Import HDRI"
          isDisabled={disabled || busy}
          onPress={() => file.current?.click()}
        />
      </Line>
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      <Rows
        layerId={layer.id}
        values={values}
        keys={["environment.intensity", "environment.rotation"]}
      />
      <Line label="Background">
        <Toggle
          label="Background"
          value={scene.background !== null}
          onChange={(v) => set("background", v ? "#000000" : null, "Background")}
          disabled={disabled}
        />
        {scene.background !== null && !disabled ? (
          <ColorField
            label="Background colour"
            value={scene.background}
            onValue={(v, edit) => edit.apply([op("background", v)], `${scene.id}:background`)}
          />
        ) : null}
      </Line>
      <Line label="Floor">
        <Toggle
          label="Floor"
          value={Boolean(scene.ground)}
          onChange={(v) =>
            set(
              "ground",
              v
                ? {
                    y: { v: -Math.round(comp.height * 0.25) },
                    shadow: { v: 0.5 },
                    softness: { v: 0.6 },
                    reflection: { v: 0.1 },
                  }
                : undefined,
              "Floor",
            )
          }
          disabled={disabled}
        />
      </Line>
      <Rows
        layerId={layer.id}
        values={values}
        keys={["ground.y", "ground.shadow", "ground.softness", "ground.reflection"]}
      />
      <Line label="Haze">
        <Toggle
          label="Haze"
          value={Boolean(scene.haze)}
          onChange={(v) =>
            set(
              "haze",
              v
                ? { color: { v: "#0b0e14" }, density: { v: 0.3 }, beams: { v: 2 }, forward: 0.4 }
                : undefined,
              "Haze",
            )
          }
          disabled={disabled}
        />
      </Line>
      <Rows
        layerId={layer.id}
        values={values}
        keys={["haze.color", "haze.density", "haze.beams"]}
      />
      {scene.haze ? (
        <Line label="Low haze">
          <Toggle
            label="Low haze"
            value={Boolean(scene.haze.layer)}
            onChange={(v) =>
              set(
                "haze.layer",
                v
                  ? {
                      y: { v: scene.ground?.y.v ?? -Math.round(comp.height * 0.25) },
                      depth: { v: Math.round(comp.height * 0.6) },
                    }
                  : undefined,
                "Low haze",
              )
            }
            disabled={disabled}
          />
        </Line>
      ) : null}
      <Rows layerId={layer.id} values={values} keys={["haze.layer.y", "haze.layer.depth"]} />
    </Section>
  );
}
