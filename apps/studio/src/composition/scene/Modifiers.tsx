import {
  createModifier,
  isSolid,
  MODIFIER_NAMES,
  type Modifier,
  type ModifierKind,
  modifierObjects,
  type Operation,
  type Scene,
  type SceneObject,
  type SceneObjectOf,
  type Vec3,
} from "@rune/document";
import { ChevronDown, ChevronUp, Plus, Power, Trash2 } from "lucide-react";
import { Button as RacButton } from "react-aria-components";
import { canCompile } from "../../platform/compiled.ts";
import { IconButton, Menu, MenuItem, Segmented } from "../../ui/primitives.tsx";
import { useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import { Line, PropLine, Section, Select, Toggle } from "../inspector/parts.tsx";
import { useStageLink } from "../mesh/stage-link.ts";
import { NumberField } from "../ValueFields.tsx";
import { type SceneContext, valuesUnder } from "./fields.tsx";

/** Steps worked out on top of an object: what lies below them stays editable. */

type Solid = Exclude<SceneObject, SceneObjectOf<"group" | "light" | "camera">>;
const KINDS = Object.keys(MODIFIER_NAMES) as ModifierKind[];

/** Whether `id`, or a body it is combined with, needs `object`: that would never end. */
function needs(scene: Scene, id: string, object: string): boolean {
  const queue = [id];
  const seen = new Set(queue);
  for (const at of queue) {
    if (at === object) return true;
    const o = scene.objects[at];
    for (const next of o ? modifierObjects(o) : []) {
      if (!seen.has(next)) queue.push(next);
      seen.add(next);
    }
  }
  return false;
}

/** Values that suit the object, so that a new step shows at once and does not overwhelm. */
function fresh(kind: ModifierKind, size: Vec3, scene: Scene, object: Solid): Modifier {
  const [w, h, d] = size.map((v) => v || 1) as Vec3;
  const long = Math.max(w, h, d);
  const even = (v: number) => Number(v.toPrecision(2));
  const thin = Math.min(...[w, h, d].filter((v) => v > long * 1e-3));
  switch (kind) {
    case "array":
      return createModifier(kind, { offset: { v: [even(w * 1.1), 0, 0] } });
    case "bevel":
      return createModifier(kind, { width: { v: even(thin * 0.05) } });
    case "thickness":
      return createModifier(kind, { amount: { v: even(long * 0.03) } });
    case "bend":
      return createModifier(kind, { axis: w >= h ? "x" : "y" });
    case "boolean": {
      // The object after this one in the list is the likeliest partner.
      const at = scene.objectOrder.indexOf(object.id);
      const order = [...scene.objectOrder.slice(at + 1), ...scene.objectOrder.slice(0, at)];
      const other = order.find((id) => isSolid(scene.objects[id]) && !needs(scene, id, object.id));
      return createModifier(kind, other ? { objectId: other } : {});
    }
    default:
      return createModifier(kind);
  }
}

export function Modifiers(props: SceneContext & { object: Solid }) {
  const { comp, layer, scene, object } = props;
  const session = useSession();
  const disabled = Boolean(layer.locked || object.locked);
  const list = object.modifiers ?? [];
  const at = `object/${object.id}/`;
  const values = valuesUnder(layer, at, disabled);
  const op = (path: string, value: unknown) => setOp(comp, layer.id, at + path, value);
  const set = (path: string, value: unknown, label: string) =>
    session.run([op(path, value)], label);
  const write = (next: Modifier[], label: string, more: Operation[] = []) =>
    session.run([op("modifiers", next.length ? next : undefined), ...more], label);

  const link = useStageLink(session);
  const frame = link?.scene(layer.id);
  const problems =
    list.length && link && frame ? link.renderer.modifierProblems(frame, object.id) : null;
  const on = list.filter((m) => !m.off);

  const add = (kind: ModifierKind) => {
    const box = frame && link?.renderer.boxOf(frame, object.id);
    const size = box ? (box.max.map((v, i) => v - box.min[i]!) as Vec3) : ([100, 100, 100] as Vec3);
    const made = fresh(kind, size, scene, object);
    const other = made.kind === "boolean" ? scene.objects[made.objectId ?? ""] : undefined;
    // What cuts is seldom meant to be seen itself.
    const hide: Operation[] =
      other && !other.hidden && !other.locked
        ? [setOp(comp, layer.id, `object/${other.id}/hidden`, true)]
        : [];
    write([...list, made], `Add ${MODIFIER_NAMES[kind].toLowerCase()}`, hide);
  };
  const move = (i: number, by: number) => {
    const next = list.slice();
    const [m] = next.splice(i, 1);
    if (m) next.splice(i + by, 0, m);
    write(next, "Move modifier");
  };

  return (
    <Section
      label="Modifiers"
      title="Modifiers"
      folded={!list.length}
      actions={
        list.length < 32 ? (
          <Menu
            trigger={
              <RacButton
                className="btn btn-icon btn-small"
                aria-label="Add modifier"
                isDisabled={disabled}
              >
                <Plus size={14} aria-hidden />
              </RacButton>
            }
          >
            {KINDS.filter((kind) => kind !== "boolean" || canCompile()).map((kind) => (
              <MenuItem key={kind} id={kind} onAction={() => add(kind)}>
                {MODIFIER_NAMES[kind]}
              </MenuItem>
            ))}
          </Menu>
        ) : null
      }
    >
      {list.map((m, i) => {
        const name = MODIFIER_NAMES[m.kind];
        const problem = m.off ? undefined : problems?.get(on.indexOf(m));
        const path = `modifiers.${m.id}`;
        const row = (key: string, label: string) => {
          const prop = values.get(`${path}.${key}`);
          return prop ? <PropLine key={key} layerId={layer.id} prop={{ ...prop, label }} /> : null;
        };
        const number = (
          label: string,
          key: string,
          value: number,
          limits: { min: number; max: number; scale?: number; unit?: string },
          whole = true,
        ) => (
          <Line label={label} key={key}>
            <NumberField
              label={`${name} ${label.toLowerCase()}`}
              value={value}
              disabled={disabled}
              {...limits}
              onValue={(n, edit) =>
                edit.apply(
                  [op(`${path}.${key}`, whole ? Math.round(n) : n)],
                  `${object.id}:${path}.${key}`,
                )
              }
            />
          </Line>
        );
        const toggle = (label: string, key: string, value: boolean) => (
          <Line label={label} key={key}>
            <Toggle
              label={`${name} ${label.toLowerCase()}`}
              value={value}
              onChange={(v) => set(`${path}.${key}`, v, name)}
              disabled={disabled}
            />
          </Line>
        );
        const axis = (value: "x" | "y" | "z") => (
          <Line label="Axis" key="axis">
            <Segmented<"x" | "y" | "z">
              label={`${name} axis`}
              value={value}
              onChange={(v) => !disabled && set(`${path}.axis`, v, `${name} axis`)}
              options={[
                { id: "x", label: "X" },
                { id: "y", label: "Y" },
                { id: "z", label: "Z" },
              ]}
            />
          </Line>
        );
        const percent = { min: 0, max: 1, scale: 100, unit: "%" };
        const fields = () => {
          switch (m.kind) {
            case "mirror":
              return [axis(m.axis), row("at", "Position"), toggle("Cut", "cut", m.cut)];
            case "array":
              return [
                number("Count", "count", m.count, { min: 1, max: 1000 }),
                row("offset", "Step"),
                row("turn", "Turn"),
                toggle("Join", "join", m.join),
              ];
            case "subdivide":
              return [
                number("Levels", "levels", m.levels, { min: 1, max: 6 }),
                toggle("Smooth", "smooth", m.smooth),
              ];
            case "bevel":
              return [
                row("width", "Width"),
                number("Segments", "segments", m.segments, { min: 1, max: 32 }),
                number("Roundness", "profile", m.profile, percent, false),
                number("From angle", "angle", m.angle, { min: 0, max: 180, unit: "°" }, false),
              ];
            case "boolean":
              return [
                <Line label="Do" key="how">
                  <Segmented<"union" | "subtract" | "intersect">
                    label="Boolean kind"
                    value={m.how}
                    onChange={(v) => !disabled && set(`${path}.how`, v, "Boolean kind")}
                    options={[
                      { id: "union", label: "Join" },
                      { id: "subtract", label: "Cut" },
                      { id: "intersect", label: "Overlap" },
                    ]}
                  />
                </Line>,
                <Select
                  key="with"
                  label="With"
                  name="Boolean object"
                  value={m.objectId ?? ""}
                  options={[
                    ["", "None"],
                    ...scene.objectOrder.flatMap((id) => {
                      const o = scene.objects[id];
                      return o && isSolid(o) && !needs(scene, id, object.id)
                        ? [[id, o.name] as const]
                        : [];
                    }),
                  ]}
                  onChange={(v) => set(`${path}.objectId`, v || undefined, "Boolean object")}
                  disabled={disabled}
                />,
              ];
            case "thickness":
              return [
                row("amount", "Amount"),
                <Select
                  key="side"
                  label="Side"
                  name="Thickness side"
                  value={String(Math.sign(m.side))}
                  options={[
                    ["-1", "Inwards"],
                    ["0", "Both"],
                    ["1", "Outwards"],
                  ]}
                  onChange={(v) => set(`${path}.side`, Number(v), "Thickness side")}
                  disabled={disabled}
                />,
              ];
            case "smooth":
              return [
                number("Strength", "strength", m.strength, percent, false),
                number("Repeat", "repeat", m.repeat, { min: 0, max: 100 }),
              ];
            case "bend":
            case "twist":
              return [
                axis(m.axis),
                row("angle", "Angle"),
                m.kind === "bend" ? row("direction", "Direction") : null,
                row("from", "From"),
                row("to", "To"),
              ];
          }
        };
        return (
          <fieldset key={m.id} className="ci-item" data-off={m.off || undefined}>
            <legend className="sr-only">{name}</legend>
            <div className="ci-item-head">
              <IconButton
                icon={Power}
                label={`${name} on`}
                aria-pressed={!m.off}
                isDisabled={disabled}
                onPress={() => set(`${path}.off`, m.off ? undefined : true, "Modifier switch")}
              />
              <span className="ci-name">{name}</span>
              <IconButton
                icon={ChevronUp}
                label={`Move ${name} up`}
                isDisabled={disabled || i === 0}
                onPress={() => move(i, -1)}
              />
              <IconButton
                icon={ChevronDown}
                label={`Move ${name} down`}
                isDisabled={disabled || i === list.length - 1}
                onPress={() => move(i, 1)}
              />
              <IconButton
                icon={Trash2}
                label={`Delete ${name}`}
                isDisabled={disabled}
                onPress={() =>
                  write(
                    list.filter((x) => x.id !== m.id),
                    "Delete modifier",
                  )
                }
              />
            </div>
            {m.off ? null : fields()}
            {problem ? (
              <p className="field-error" role="status">
                {problem}
              </p>
            ) : null}
          </fieldset>
        );
      })}
    </Section>
  );
}
