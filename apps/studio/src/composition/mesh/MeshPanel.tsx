import type { Vec2, Vec3 } from "@rune/document";
import { edgesOf, facesOf, type Mesh, type Picked, SEAM, SHARP } from "@rune/mesh";
import { useStore } from "zustand";
import { Button } from "../../ui/primitives.tsx";
import { useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import { Line, Section, Select, Toggle } from "../inspector/parts.tsx";
import type { SceneContext } from "../scene/fields.tsx";
import { NumberField } from "../ValueFields.tsx";
import { firstStep, sizeOf } from "./commands.ts";
import { LayoutSection } from "./LayoutSection.tsx";
import { changeLast, current, meshState, type Options, runStep, type Target } from "./state.ts";
import { chosenFaces, STEP_NAMES, type Step, type StepOf } from "./steps.ts";

/** The numbers of the mesh being edited: the last step, or the one the tool would make. */

const WAYS: readonly [StepOf<"extrude">["way"], string][] = [
  ["together", "Straight"],
  ["outwards", "Outwards"],
  ["single", "Each face"],
];

type Write = (step: Step) => void;

function StepFields({ step, size, write }: { step: Step; size: number; write: Write }) {
  const name = STEP_NAMES[step.kind];
  const number = (
    label: string,
    value: number,
    set: (n: number) => Step,
    limits: { min?: number; max?: number; step?: number; scale?: number; unit?: string } = {},
  ) => (
    <Line label={label}>
      <NumberField
        label={`${name} ${label.toLowerCase()}`}
        value={value}
        {...limits}
        onValue={(n) => write(set(n))}
      />
    </Line>
  );
  const fine = Math.max(0.01, size / 100);
  const reach = (from: StepOf<"move" | "turn" | "scale" | "inflate">) =>
    number("Soft reach", from.reach, (n) => ({ ...from, reach: n }), { min: 0, max: 1e6 });
  switch (step.kind) {
    case "move":
    case "turn":
    case "scale": {
      const more = { move: {}, turn: { unit: "°" }, scale: { scale: 100, unit: "%" } }[step.kind];
      return (
        <>
          <Line label={name}>
            <span className="num-pair">
              {(["X", "Y", "Z"] as const).map((axis, i) => (
                <NumberField
                  key={axis}
                  label={`${name} ${axis}`}
                  value={step.by[i]!}
                  {...more}
                  onValue={(n) => write({ ...step, by: step.by.with(i, n) as Vec3 })}
                />
              ))}
            </span>
          </Line>
          {reach(step)}
        </>
      );
    }
    case "inflate":
      return (
        <>
          {number("Distance", step.distance, (n) => ({ ...step, distance: n }), { step: fine })}
          {reach(step)}
        </>
      );
    case "extrude":
      return (
        <>
          {number("Distance", step.distance, (n) => ({ ...step, distance: n }), { step: fine })}
          <Select
            label="Way"
            name="Extrude way"
            value={step.way}
            options={WAYS}
            onChange={(way) => write({ ...step, way: way as StepOf<"extrude">["way"] })}
          />
        </>
      );
    case "inset":
      return (
        <>
          {number("Width", step.amount, (n) => ({ ...step, amount: n }), { min: 0, step: fine })}
          {number("Depth", step.depth, (n) => ({ ...step, depth: n }), { step: fine })}
          <Line label="Each face">
            <Toggle
              label="Inset each face"
              value={step.single}
              onChange={(single) => write({ ...step, single })}
            />
          </Line>
        </>
      );
    case "bevel":
      return (
        <>
          {number("Width", step.width, (n) => ({ ...step, width: n }), { min: 0, step: fine })}
          {number("Segments", step.segments, (n) => ({ ...step, segments: Math.round(n) }), {
            min: 1,
            max: 32,
          })}
          {number("Roundness", step.profile, (n) => ({ ...step, profile: n }), {
            min: 0,
            max: 1,
            scale: 100,
            unit: "%",
          })}
        </>
      );
    case "loop":
      return (
        <>
          {number("Cuts", step.count, (n) => ({ ...step, count: Math.round(n) }), {
            min: 1,
            max: 200,
          })}
          {number("Slide", step.slide, (n) => ({ ...step, slide: n }), {
            min: -1,
            max: 1,
            scale: 100,
            unit: "%",
          })}
        </>
      );
    case "bridge":
      return (
        <>
          {number("Segments", step.segments, (n) => ({ ...step, segments: Math.round(n) }), {
            min: 1,
            max: 200,
          })}
          {number("Twist", step.twist, (n) => ({ ...step, twist: Math.round(n) }), {
            min: -1000,
            max: 1000,
          })}
        </>
      );
    case "layout":
      return (
        <>
          <Line label="Position">
            <span className="num-pair">
              {(["X", "Y"] as const).map((axis, i) => (
                <NumberField
                  key={axis}
                  label={`Texture ${axis}`}
                  value={step.by[i]!}
                  scale={100}
                  unit="%"
                  onValue={(n) => write({ ...step, by: step.by.with(i, n) as Vec2 })}
                />
              ))}
            </span>
          </Line>
          {number("Turn", step.turn, (n) => ({ ...step, turn: n }), { unit: "°" })}
          {number("Size", step.scale, (n) => ({ ...step, scale: n }), {
            min: 0.01,
            max: 100,
            scale: 100,
            unit: "%",
          })}
        </>
      );
    case "weld":
      return number("Within", step.within, (n) => ({ ...step, within: n }), {
        min: 0,
        step: fine,
      });
    default:
      return null;
  }
}

const NAMES = { point: "points", edge: "edges", face: "faces" } as const;

/** One answer for all, or "Mixed". */
const same = <T,>(values: readonly T[]): T | null =>
  values.length && values.every((v) => v === values[0]) ? (values[0] as T) : null;

export function MeshPanel({ comp, layer, scene, target }: SceneContext & { target: Target }) {
  const session = useSession();
  const store = meshState(session);
  const { last, tool, options, reach, through } = useStore(store);
  const now = current(session);
  if (!now) return <p className="ci-note">The mesh is not on this device.</p>;
  const { mesh, picked } = now;
  const step = last?.step ?? firstStep(session, tool);
  const size = sizeOf(mesh);

  const write: Write = (next) => {
    if (last) return changeLast(session, next);
    // Nothing done yet: the first number makes the step. What a tool starts with is kept.
    keep(next);
    runStep(session, next);
  };
  const keep = (from: Step) => {
    const set: Partial<Options> =
      from.kind === "extrude"
        ? { way: from.way }
        : from.kind === "inset"
          ? { single: from.single }
          : from.kind === "bevel"
            ? { segments: from.segments, profile: from.profile }
            : from.kind === "loop"
              ? { count: from.count }
              : {};
    store.setState({ options: { ...options, ...set } });
  };
  const again = firstStep(session, tool);
  const moves = tool === "move" || tool === "turn" || tool === "scale";
  const total = { point: mesh.pointCount, edge: mesh.edges().length, face: mesh.faceCount };
  return (
    <>
      <Section
        label="Mesh step"
        title={step ? STEP_NAMES[step.kind] : STEP_NAMES[tool]}
        actions={
          !moves && again && picked.ids.length ? (
            <Button className="btn-small" onPress={() => runStep(session, again)}>
              {STEP_NAMES[again.kind]}
            </Button>
          ) : null
        }
      >
        <p className="ci-note" data-testid="mesh-count" aria-live="polite">
          {picked.ids.length} of {total[picked.mode]} {NAMES[picked.mode]}
        </p>
        {step && (last || picked.ids.length) ? (
          <StepFields
            step={step}
            size={size}
            write={(next) => {
              keep(next);
              write(next);
            }}
          />
        ) : null}
        {moves && !last ? (
          <Line label="Soft reach">
            <NumberField
              label="Soft reach"
              value={reach}
              min={0}
              onValue={(n) => store.setState({ reach: n })}
            />
          </Line>
        ) : null}
        <Line label="Through">
          <Toggle
            label="Pick what is behind"
            value={through}
            onChange={(v) => store.setState({ through: v })}
          />
        </Line>
      </Section>
      <Look {...{ comp, layer, scene, target, mesh, picked }} />
      <LayoutSection disabled={Boolean(layer.locked || target.object.locked)} />
    </>
  );
}

function Look({
  comp,
  layer,
  scene,
  target: { object },
  mesh,
  picked,
}: SceneContext & { target: Target; mesh: Mesh; picked: Picked }) {
  const session = useSession();
  const faces = chosenFaces(mesh, picked);
  const material = same(faces.map((f) => mesh.material[f]!));
  const smooth = same(faces.map((f) => mesh.smooth[f] === 1));
  const edges = picked.ids.length ? edgesOf(mesh, picked) : [];
  const marked = (bit: number) => same(edges.map((h) => (mesh.marks[h]! & bit) !== 0));
  const disabled = Boolean(layer.locked || object.locked);
  const mixed = (value: boolean | null, options: readonly [string, string]) => ({
    value: value === null ? "" : value ? "on" : "off",
    options: [
      ...(value === null ? [["", "Mixed"] as const] : []),
      ["on", options[0]] as const,
      ["off", options[1]] as const,
    ],
  });
  const use = (id: string) => {
    if (!id) return;
    const at = object.materials.indexOf(id);
    if (at >= 0) {
      runStep(session, { kind: "paint", material: at });
      return;
    }
    // A slot nothing uses is taken over before a new one is made.
    const used = new Set(mesh.material);
    const free = object.materials.findIndex((_, i) => !used.has(i));
    const slot = free >= 0 ? free : object.materials.length;
    if (slot >= 64) {
      session.view.getState().set({ notice: "A mesh has at most 64 materials." });
      return;
    }
    const next = object.materials.slice();
    next[slot] = id;
    runStep(session, { kind: "paint", material: slot }, [
      setOp(comp, layer.id, `object/${object.id}/materials`, next),
    ]);
  };
  return (
    <Section
      label="Mesh look"
      title={
        picked.ids.length
          ? `Picked ${facesOf(mesh, picked).length ? "faces" : "part"}`
          : "All faces"
      }
    >
      <Select
        label="Material"
        name="Face material"
        value={material === null ? "" : (object.materials[material] ?? object.materials[0]!)}
        options={[
          ...(material === null ? [["", "Mixed"] as const] : []),
          ...Object.values(scene.materials).map((m) => [m.id, m.name] as const),
        ]}
        onChange={use}
        disabled={disabled}
      />
      <Select
        label="Shading"
        name="Face shading"
        {...mixed(smooth, ["Smooth", "Flat"])}
        onChange={(v) => v && runStep(session, { kind: "shade", smooth: v === "on" })}
        disabled={disabled}
      />
      {edges.length ? (
        <>
          <Select
            label="Edges"
            name="Edge sharpness"
            {...mixed(marked(SHARP), ["Sharp", "Soft"])}
            onChange={(v) => v && runStep(session, { kind: "mark", mark: "sharp", on: v === "on" })}
            disabled={disabled}
          />
          <Select
            label="Seam"
            name="Texture seam"
            {...mixed(marked(SEAM), ["Seam", "None"])}
            onChange={(v) => v && runStep(session, { kind: "mark", mark: "seam", on: v === "on" })}
            disabled={disabled}
          />
        </>
      ) : null}
    </Section>
  );
}
