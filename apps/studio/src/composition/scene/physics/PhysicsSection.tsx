import { isSolid, type Physics, type SceneObject, type SceneObjectOf } from "@rune/document";
import { useEffect, useRef, useState } from "react";
import { reportError } from "../../../engine/errors.ts";
import { canCompile } from "../../../platform/compiled.ts";
import { Button } from "../../../ui/primitives.tsx";
import { useSession, useView } from "../../context.tsx";
import { setOp } from "../../edits.ts";
import { Line, Section, Select } from "../../inspector/parts.tsx";
import { NumberField } from "../../ValueFields.tsx";
import type { SceneContext } from "../fields.tsx";

/** How bodies behave when they fall, for all picked ones at once. */

type Solid = Exclude<SceneObject, SceneObjectOf<"group" | "light" | "camera">>;
const DEFAULTS = { weight: 1, bounce: 0.2, friction: 0.6 };
const NAMES = { weight: "Weight", bounce: "Bounce", friction: "Friction" } as const;
type Value = keyof typeof NAMES;

export function PhysicsSection({ comp, layer, scene, object }: SceneContext & { object: Solid }) {
  const session = useSession();
  const picked = useView((s) => s.objects);
  const [done, setDone] = useState<number | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const disabled = Boolean(layer.locked || object.locked);

  const list = (picked.includes(object.id) ? picked : [object.id]).flatMap((id) => {
    const o = scene.objects[id];
    return o && isSolid(o) && !o.locked ? [o as Solid] : [];
  });
  const all = list.length ? list : [object];
  const kinds = new Set(all.map((o) => o.physics?.kind ?? ""));
  const kind = kinds.size === 1 ? [...kinds][0] : "mixed";
  const falls = all.some((o) => o.physics?.kind === "falls");
  const bodies = all.filter((o) => o.physics);
  const any = Object.values(scene.objects).some(
    (o) => "physics" in o && o.physics?.kind === "falls",
  );

  const choose = (next: string) => {
    if (next === "mixed") return;
    session.run(
      all.map((o) =>
        setOp(
          comp,
          layer.id,
          `object/${o.id}/physics`,
          next ? { ...o.physics, kind: next as Physics["kind"] } : undefined,
        ),
      ),
      "Physics",
    );
  };
  const field = (
    key: Value,
    limits: { min: number; max: number; scale?: number; unit?: string },
  ) => {
    const of = key === "weight" ? bodies.filter((o) => o.physics?.kind === "falls") : bodies;
    const values = of.map((o) => o.physics?.[key] ?? DEFAULTS[key]);
    const mixed = values.some((v) => v !== values[0]);
    return (
      <Line label={mixed ? `${NAMES[key]} · Mixed` : NAMES[key]}>
        <NumberField
          label={NAMES[key]}
          value={values[0] ?? DEFAULTS[key]}
          step={key === "weight" ? 0.05 : 1}
          disabled={disabled}
          {...limits}
          onValue={(n, edit) =>
            edit.apply(
              of.map((o) => setOp(comp, layer.id, `object/${o.id}/physics.${key}`, n)),
              `${of.map((o) => o.id).join()}:physics.${key}`,
            )
          }
        />
      </Line>
    );
  };
  const start = async () => {
    setDone(0);
    // Until the tools are there, cancelling only has to be remembered.
    let gone = false;
    stop.current = () => {
      gone = true;
      setDone(null);
    };
    try {
      const { startFall } = await import("./run.ts");
      if (gone) return;
      const end = startFall(session, layer.id, {
        progress: setDone,
        end: () => {
          stop.current = null;
          setDone(null);
        },
      });
      if (stop.current) stop.current = end;
    } catch (error) {
      session.view.getState().set({ notice: reportError(error, "physics").message });
      setDone(null);
    }
  };

  return (
    <Section label="Physics" title="Physics" folded={!kind}>
      <Select
        label="Body"
        value={kind ?? ""}
        options={[
          ["", "None"],
          ["falls", "Falls"],
          ["stands", "Stands"],
          ...(kind === "mixed" ? [["mixed", "Mixed"] as const] : []),
        ]}
        onChange={choose}
        disabled={disabled || done !== null}
      />
      {falls ? field("weight", { min: 0.01, max: 100 }) : null}
      {bodies.length ? (
        <>
          {field("bounce", { min: 0, max: 1, scale: 100, unit: "%" })}
          {field("friction", { min: 0, max: 2, scale: 100, unit: "%" })}
        </>
      ) : null}
      {any && bodies.length && canCompile() ? (
        done === null ? (
          <Button isDisabled={Boolean(layer.locked)} onPress={() => void start()}>
            Simulate from playhead
          </Button>
        ) : (
          <div className="comp-progress">
            <progress aria-label="Simulation progress" value={done} max={1} />
            <Button onPress={() => stop.current?.()}>Cancel</Button>
          </div>
        )
      ) : null}
    </Section>
  );
}
