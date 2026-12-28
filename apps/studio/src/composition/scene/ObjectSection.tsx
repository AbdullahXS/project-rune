import {
  createId,
  createTextAnimator,
  type RuneDocument,
  type SceneObject,
  type SceneObjectOf,
  type SceneTextAnimator,
  SELECTOR_SHAPES,
  type Vec3,
} from "@rune/document";
import { naturalDistance, objectMatrix } from "@rune/motion";
import { Plus, Power, RefreshCw, Trash2 } from "lucide-react";
import { Button as RacButton } from "react-aria-components";
import { IconButton, Menu, MenuItem, Segmented } from "../../ui/primitives.tsx";
import { useSession } from "../context.tsx";
import { setOp, writeValue } from "../edits.ts";
import { Line, PropLine, Section, Select, Toggle } from "../inspector/parts.tsx";
import { MeshSection } from "../mesh/MeshSection.tsx";
import type { Prop } from "../properties.ts";
import { NumberField } from "../ValueFields.tsx";
import { toSceneTime } from "./bind.ts";
import {
  aimRotation,
  assignMaterial,
  type CopiesKind,
  type FaceSlot,
  LIGHT_NAMES,
  LIGHTS,
  newMaterial,
  SHAPE_NAMES,
  SHAPES,
} from "./build.ts";
import {
  pictureFor,
  pictureOptions,
  pictureValue,
  Rows,
  type SceneContext,
  Swatch,
  valuesUnder,
} from "./fields.tsx";
import { Modifiers } from "./Modifiers.tsx";
import { PhysicsSection } from "./physics/PhysicsSection.tsx";

/** Everything about the picked object. */

type Props<T extends SceneObject = SceneObject> = SceneContext & {
  doc: RuneDocument;
  object: T;
};

function useObject({ comp, layer, object }: Props) {
  const session = useSession();
  const disabled = Boolean(layer.locked || object.locked);
  const at = `object/${object.id}/`;
  const set = (path: string, value: unknown, label: string) =>
    session.run([setOp(comp, layer.id, at + path, value)], label);
  /** A number that cannot be animated; a drag is one step. */
  const field = (
    label: string,
    path: string,
    value: number,
    limits: { min: number; max: number; step?: number; scale?: number; unit?: string },
    change: (n: number) => unknown = (n) => n,
  ) => (
    <NumberField
      key={label}
      label={`${object.name} ${label}`}
      value={value}
      disabled={disabled}
      {...limits}
      onValue={(n, edit) =>
        edit.apply([setOp(comp, layer.id, at + path, change(n))], `${object.id}:${path}:${label}`)
      }
    />
  );
  return { session, disabled, at, set, field, values: valuesUnder(layer, at, disabled) };
}

// ── materials ───────────────────────────────────────────────────────────────

/** The material of one face or part, with a swatch that opens it. */
function Slot({
  props,
  label,
  slot,
  value,
  none,
}: {
  props: Props;
  label: string;
  slot: FaceSlot | { part: string };
  value: string | undefined;
  /** What "no material here" is called; without it there is always one. */
  none?: string | undefined;
}) {
  const { layer, scene, object } = props;
  const session = useSession();
  const disabled = Boolean(layer.locked || object.locked);
  const name = `${label} material`;
  const assign = (id: string) => {
    if (id !== "+") {
      session.run(assignMaterial(layer, object, slot, id || undefined), "Assign material");
      return;
    }
    const made = newMaterial(layer, scene);
    session.run([...made.ops, ...assignMaterial(layer, object, slot, made.id)], "New material");
  };
  return (
    <Line label={label}>
      <button
        type="button"
        className="sc-swatch"
        aria-label={`Edit ${name}`}
        disabled={!value}
        onClick={() => value && session.view.getState().set({ material: value })}
      >
        <Swatch material={scene.materials[value ?? ""]} />
      </button>
      <select
        className="input"
        aria-label={name}
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => assign(e.target.value)}
      >
        {none ? <option value="">{none}</option> : null}
        {Object.values(scene.materials).map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
        <option value="+">New material</option>
      </select>
    </Line>
  );
}

/** What is changed most about a material, without going to it. */
function Look({ props: { layer, object }, material }: { props: Props; material: string }) {
  const disabled = Boolean(layer.locked || object.locked);
  const values = valuesUnder(layer, `material/${material}/`, disabled);
  return <Rows layerId={layer.id} values={values} keys={["color", "roughness", "metalness"]} />;
}

// ── text ────────────────────────────────────────────────────────────────────

const ANIMATED = {
  position: "Position",
  rotation: "Rotation",
  scale: "Scale",
  opacity: "Opacity",
} as const;
type AnimatedKey = keyof typeof ANIMATED;
const ANIMATED_KEYS = Object.keys(ANIMATED) as AnimatedKey[];

/** A change that shows at once. */
function animatorStart(key: AnimatedKey, size: number) {
  if (key === "position") return { v: [0, -Math.round(size * 0.5), 0] as Vec3 };
  if (key === "rotation") return { v: [90, 0, 0] as Vec3 };
  if (key === "scale") return { v: [0.5, 0.5, 0.5] as Vec3 };
  return { v: 0 };
}

const SELECTOR_NAMES: Record<(typeof SELECTOR_SHAPES)[number], string> = {
  square: "Square",
  "ramp-up": "Ramp up",
  "ramp-down": "Ramp down",
  triangle: "Triangle",
  round: "Round",
  smooth: "Smooth",
};

function LetterAnimation(props: Props<SceneObjectOf<"text">>) {
  const { layer, object } = props;
  const { disabled, set, field, values } = useObject(props);
  const list = object.animators ?? [];
  const add = (key: AnimatedKey) => {
    const taken = new Set(list.map((a) => a.name));
    let n = 1;
    while (taken.has(`Animator ${n}`)) n++;
    const { id, name, selector } = createTextAnimator({ name: `Animator ${n}` }, createId);
    const made: SceneTextAnimator = {
      id,
      name,
      selector,
      [key]: animatorStart(key, object.size.v),
    };
    set("animators", [...list, made], "Add animator");
  };
  const menu = (label: string, keys: AnimatedKey[], pick: (key: AnimatedKey) => void) => (
    <Menu
      trigger={
        <RacButton
          className="btn btn-icon btn-small"
          aria-label={label}
          isDisabled={disabled || (keys.length === 0 && list.length >= 32)}
        >
          <Plus size={14} aria-hidden />
        </RacButton>
      }
    >
      {keys.map((key) => (
        <MenuItem key={key} id={key} onAction={() => pick(key)}>
          {ANIMATED[key]}
        </MenuItem>
      ))}
    </Menu>
  );
  return (
    <Section
      label="Letter animation"
      title="Letter animation"
      folded={!list.length}
      actions={list.length < 32 ? menu("Add animator", ANIMATED_KEYS, add) : null}
    >
      {list.map((a) => {
        const at = `animators.${a.id}`;
        const s = a.selector;
        const missing = ANIMATED_KEYS.filter((k) => !a[k]);
        // Named by the animator, so that two of them can be told apart.
        const row = (key: string, label: string, onRemove?: () => void) => {
          const prop = values.get(`${at}.${key}`);
          if (!prop) return null;
          const named: Prop = { ...prop, group: `${object.name} ${a.name}`, label };
          return <PropLine key={key} layerId={layer.id} prop={named} onRemove={onRemove} />;
        };
        return (
          <fieldset key={a.id} className="ci-item ci-animator" data-off={a.off || undefined}>
            <legend className="sr-only">{a.name}</legend>
            <div className="ci-item-head">
              <IconButton
                icon={Power}
                label={`${a.name} on`}
                aria-pressed={!a.off}
                isDisabled={disabled}
                onPress={() => set(`${at}.off`, a.off ? undefined : true, "Animator switch")}
              />
              <input
                key={a.name}
                className="input ci-name"
                aria-label={`${a.name} name`}
                defaultValue={a.name}
                maxLength={120}
                readOnly={disabled}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                onBlur={(e) => {
                  const next = e.target.value.trim();
                  if (next && next !== a.name) set(`${at}.name`, next, "Rename animator");
                  else e.target.value = a.name;
                }}
              />
              {missing.length
                ? menu(`Add property to ${a.name}`, missing, (key) =>
                    set(`${at}.${key}`, animatorStart(key, object.size.v), "Add property"),
                  )
                : null}
              <IconButton
                icon={Trash2}
                label={`Delete ${a.name}`}
                isDisabled={disabled}
                onPress={() =>
                  set(
                    "animators",
                    list.length > 1 ? list.filter((x) => x.id !== a.id) : undefined,
                    "Delete animator",
                  )
                }
              />
            </div>
            <Line label="Affects">
              <Segmented<"letter" | "word" | "line">
                label={`${a.name} unit`}
                value={s.unit}
                onChange={(v) => !disabled && set(`${at}.selector.unit`, v, "Selector unit")}
                options={[
                  { id: "letter", label: "Letters" },
                  { id: "word", label: "Words" },
                  { id: "line", label: "Lines" },
                ]}
              />
            </Line>
            <Select
              label="Shape"
              name={`${a.name} shape`}
              value={s.shape}
              options={SELECTOR_SHAPES.map((v) => [v, SELECTOR_NAMES[v]] as const)}
              onChange={(v) => set(`${at}.selector.shape`, v, "Selector shape")}
              disabled={disabled}
            />
            {row("selector.start", "Start")}
            {row("selector.end", "End")}
            {row("selector.offset", "Offset")}
            {row("selector.amount", "Amount")}
            <Line label="Shuffle">
              <Toggle
                label={`${a.name} shuffle`}
                value={s.shuffle !== undefined}
                onChange={(v) => set(`${at}.selector.shuffle`, v ? 1 : undefined, "Shuffle")}
                disabled={disabled}
              />
              {s.shuffle !== undefined ? (
                <IconButton
                  icon={RefreshCw}
                  label={`${a.name} new order`}
                  isDisabled={disabled}
                  onPress={() =>
                    set(`${at}.selector.shuffle`, ((s.shuffle ?? 0) + 1) % 100000, "New order")
                  }
                />
              ) : null}
            </Line>
            <Line label="Wiggle">
              <Toggle
                label={`${a.name} wiggle`}
                value={Boolean(s.wiggle)}
                onChange={(v) =>
                  set(`${at}.selector.wiggle`, v ? { speed: 2, seed: 1 } : undefined, "Wiggle")
                }
                disabled={disabled}
              />
              {s.wiggle
                ? field(`${a.name} wiggle speed`, `${at}.selector.wiggle.speed`, s.wiggle.speed, {
                    min: 0,
                    max: 60,
                    step: 0.1,
                    unit: "/s",
                  })
                : null}
            </Line>
            {ANIMATED_KEYS.map((key) =>
              row(key, ANIMATED[key], () =>
                set(`${at}.${key}`, undefined, `Remove ${ANIMATED[key]}`),
              ),
            )}
          </fieldset>
        );
      })}
    </Section>
  );
}

function TextFields(props: Props<SceneObjectOf<"text">>) {
  const { doc, layer, object } = props;
  const { disabled, set, values } = useObject(props);
  const commit = (text: string) => {
    if (text !== object.text) set("text", text, "Edit text");
  };
  return (
    <>
      <textarea
        key={`${object.id}:${object.text}`}
        className="input ci-text"
        aria-label={`${object.name} text`}
        defaultValue={object.text}
        rows={3}
        maxLength={2000}
        readOnly={disabled}
        onBlur={(e) => commit(e.target.value)}
      />
      <Select
        label="Font"
        value={object.font.token}
        options={Object.entries(doc.dna.font).map(
          ([key, f]) => [`font.${key}`, `${f.family} (${key})`] as const,
        )}
        onChange={(token) => set("font", { token }, "Font")}
        disabled={disabled}
      />
      <Select
        label="Weight"
        value={String(object.weight)}
        options={[100, 200, 300, 400, 500, 600, 700, 800, 900].map(
          (w) => [String(w), String(w)] as const,
        )}
        onChange={(w) => set("weight", Number(w), "Weight")}
        disabled={disabled}
      />
      <Rows layerId={layer.id} values={values} keys={["size", "tracking", "leading"]} />
      <Line label="Align">
        <Segmented<"left" | "center" | "right">
          label="Text alignment"
          value={object.align}
          onChange={(v) => !disabled && set("align", v, "Align text")}
          options={[
            { id: "left", label: "Left" },
            { id: "center", label: "Centre" },
            { id: "right", label: "Right" },
          ]}
        />
      </Line>
      <Line label="Italic">
        <Toggle
          label="Italic"
          value={Boolean(object.italic)}
          onChange={(v) => set("italic", v || undefined, "Italic")}
          disabled={disabled}
        />
      </Line>
    </>
  );
}

// ── depth, copies, shadows ──────────────────────────────────────────────────

function Extrusion(props: Props<SceneObjectOf<"text" | "vector">>) {
  const { layer, object } = props;
  const { disabled, set, field, values } = useObject(props);
  const { bevel } = object;
  // In a drawing's own units for a logo, in scene units for text.
  const unit = object.type === "text" ? object.size.v : 300;
  return (
    <Section label="Depth" title="Depth">
      <Rows layerId={layer.id} values={values} keys={["depth"]} />
      <Line label="Bevel">
        <Toggle
          label="Bevel"
          value={Boolean(bevel)}
          onChange={(v) =>
            set(
              "bevel",
              v
                ? { size: { v: Math.round(unit * 2) / 100 }, profile: "round", segments: 6 }
                : undefined,
              "Bevel",
            )
          }
          disabled={disabled}
        />
      </Line>
      {bevel ? (
        <>
          <Rows layerId={layer.id} values={values} keys={["bevel.size"]} />
          <Select
            label="Profile"
            name="Bevel profile"
            value={bevel.profile}
            options={[
              ["round", "Round"],
              ["chamfer", "Chamfer"],
            ]}
            onChange={(v) => set("bevel.profile", v, "Bevel profile")}
            disabled={disabled}
          />
          <Line label="Segments">
            {field(
              "Bevel segments",
              "bevel.segments",
              bevel.segments,
              { min: 1, max: 32 },
              Math.round,
            )}
          </Line>
        </>
      ) : null}
    </Section>
  );
}

function startCopies(kind: CopiesKind) {
  if (kind === "grid") return { kind, count: [3, 1, 1], gap: { v: [400, 400, 400] } };
  if (kind === "ring") return { kind, count: 8, radius: { v: 500 }, face: true };
  const seed = Math.floor(Math.random() * 0xffffff);
  return { kind, count: 30, box: { v: [1400, 800, 800] }, seed, turn: 180, scale: [0.3, 1] };
}

function Copies(props: Props<Exclude<SceneObject, SceneObjectOf<"light" | "camera">>>) {
  const { layer, object } = props;
  const { disabled, set, field, values } = useObject(props);
  const copies = object.copies;
  const count = { min: 1, max: 5000 };
  return (
    <Section label="Copies" title="Copies" folded={!copies}>
      <Select
        label="Copies"
        value={copies?.kind ?? ""}
        options={[
          ["", "None"],
          ["grid", "Grid"],
          ["ring", "Ring"],
          ["scatter", "Scatter"],
        ]}
        onChange={(v) => set("copies", v ? startCopies(v as CopiesKind) : undefined, "Copies")}
        disabled={disabled}
      />
      {copies?.kind === "grid" ? (
        <>
          <Line label="Count">
            <span className="num-pair">
              {(["X", "Y", "Z"] as const).map((axis, i) =>
                field(
                  `Copies ${axis}`,
                  "copies.count",
                  copies.count[i] as number,
                  { min: 1, max: 200 },
                  (n) => copies.count.with(i, Math.round(n)),
                ),
              )}
            </span>
          </Line>
          <Rows layerId={layer.id} values={values} keys={["copies.gap"]} />
        </>
      ) : null}
      {copies?.kind === "ring" ? (
        <>
          <Line label="Count">
            {field("Copy count", "copies.count", copies.count, count, Math.round)}
          </Line>
          <Rows layerId={layer.id} values={values} keys={["copies.radius"]} />
          <Line label="Face out">
            <Toggle
              label="Face out"
              value={Boolean(copies.face)}
              onChange={(v) => set("copies.face", v || undefined, "Copies face out")}
              disabled={disabled}
            />
          </Line>
        </>
      ) : null}
      {copies?.kind === "scatter" ? (
        <>
          <Line label="Count">
            {field("Copy count", "copies.count", copies.count, count, Math.round)}
          </Line>
          <Rows layerId={layer.id} values={values} keys={["copies.box"]} />
          <Line label="Seed">
            {field("Seed", "copies.seed", copies.seed, { min: 0, max: 0xffffffff }, Math.round)}
          </Line>
          <Line label="Turn">
            {field("Random turn", "copies.turn", copies.turn ?? 0, {
              min: 0,
              max: 360,
              unit: "°",
            })}
          </Line>
          <Line label="Scale">
            <span className="num-pair">
              {(["from", "to"] as const).map((end, i) => {
                const range = copies.scale ?? [1, 1];
                return field(
                  `Copy scale ${end}`,
                  "copies.scale",
                  range[i] as number,
                  { min: 0, max: 100, scale: 100, unit: "%" },
                  (n) => range.with(i, n),
                );
              })}
            </span>
          </Line>
        </>
      ) : null}
    </Section>
  );
}

function Shadows(props: Props<Exclude<SceneObject, SceneObjectOf<"group" | "light" | "camera">>>) {
  const { object } = props;
  const { disabled, set } = useObject(props);
  return (
    <>
      <Line label="Casts">
        <Toggle
          label="Casts shadows"
          value={object.castShadow ?? true}
          onChange={(v) => set("castShadow", v, "Cast shadow")}
          disabled={disabled}
        />
      </Line>
      <Line label="Receives">
        <Toggle
          label="Receives shadows"
          value={object.receiveShadow ?? true}
          onChange={(v) => set("receiveShadow", v, "Receive shadow")}
          disabled={disabled}
        />
      </Line>
    </>
  );
}

// ── shape, plane, drawing, model ────────────────────────────────────────────

function PlanePicture(props: Props<SceneObjectOf<"plane">>) {
  const { doc, comp, layer, scene, object } = props;
  const session = useSession();
  const { disabled, at, set } = useObject(props);
  const material = scene.materials[object.material];
  const current = material?.maps?.color;
  const pick = (value: string) => {
    if (!material) return;
    const { texture, ops, aspect } = pictureFor(doc, value, current);
    const map = (path: string, v: unknown) =>
      setOp(comp, layer.id, `material/${material.id}/${path}`, v);
    const [width] = object.size.v;
    session.run(
      [
        ...ops,
        map("maps.color", texture),
        // Its own colours, and its own proportions.
        ...(texture ? [map("color", { v: "#ffffff" })] : []),
        ...(aspect && !object.size.keys
          ? [setOp(comp, layer.id, `${at}size`, { v: [width, Math.round(width / aspect)] })]
          : []),
      ],
      "Picture",
    );
  };
  return (
    <>
      <Select
        label="Picture"
        name="Plane picture"
        value={pictureValue(current)}
        options={pictureOptions(doc, comp)}
        onChange={pick}
        disabled={disabled || !material}
      />
      <Line label="Two sides">
        <Toggle
          label="Both sides"
          value={Boolean(object.bothSides)}
          onChange={(v) => set("bothSides", v || undefined, "Both sides")}
          disabled={disabled}
        />
      </Line>
    </>
  );
}

function ModelFields(props: Props<SceneObjectOf<"model">>) {
  const { doc, object } = props;
  const { disabled, set, field } = useObject(props);
  const asset = doc.assets[object.assetId];
  const parts = asset?.kind === "model" ? asset.stats.parts : [];
  return (
    <>
      <Select
        label="Model"
        value={object.assetId}
        options={Object.values(doc.assets)
          .filter((a) => a.kind === "model")
          .map((a) => [a.id, a.name] as const)}
        onChange={(id) => set("assetId", id, "Replace model")}
        disabled={disabled}
      />
      <Line label="Size">{field("Model size", "fit", object.fit, { min: 0.001, max: 1e5 })}</Line>
      {parts.slice(0, 100).map((part) => (
        <Slot
          key={part}
          props={props}
          label={part}
          slot={{ part }}
          value={object.parts?.[part]}
          none="From file"
        />
      ))}
    </>
  );
}

// ── light and camera ────────────────────────────────────────────────────────

/** Objects that can be looked at. */
const targets = (props: Props) =>
  Object.values(props.scene.objects)
    .filter((o) => o.id !== props.object.id && o.type !== "light" && o.type !== "camera")
    .map((o) => [o.id, o.name] as const);

function LightFields(props: Props<SceneObjectOf<"light">>) {
  const { comp, layer, scene, object } = props;
  const { session, disabled, at, set, values } = useObject(props);
  /** Turns the light once; its rotation stays an ordinary value afterwards. */
  const aim = (id: string) => {
    const to = scene.objects[id];
    if (!to) return;
    const now = session.view.getState().time;
    const t = toSceneTime(layer, now);
    const place = (o: SceneObject) => {
      const m = objectMatrix(scene, o, t);
      return [m[12], m[13], m[14]] as Vec3;
    };
    session.run(
      writeValue(
        comp,
        { layerId: layer.id, path: `${at}rotation` },
        now,
        aimRotation(place(object), place(to)),
      ),
      "Aim light",
    );
  };
  return (
    <>
      <Select
        label="Type"
        name="Light type"
        value={object.light}
        options={LIGHTS.map((l) => [l, LIGHT_NAMES[l]] as const)}
        onChange={(v) => set("light", v, "Light type")}
        disabled={disabled}
      />
      <Rows
        layerId={layer.id}
        values={values}
        keys={["color", "intensity", "size", "angle", "softness"]}
      />
      {object.light === "point" ? null : (
        <Select
          label="Aim at"
          value=""
          options={[["", "Choose"], ...targets(props)]}
          onChange={aim}
          disabled={disabled}
        />
      )}
      <Line label="Shadow">
        <Toggle
          label="Casts shadows"
          value={Boolean(object.castShadow)}
          onChange={(v) => set("castShadow", v, "Cast shadow")}
          disabled={disabled}
        />
      </Line>
    </>
  );
}

function CameraFields(props: Props<SceneObjectOf<"camera">>) {
  const { comp, layer, object } = props;
  const { disabled, set, values } = useObject(props);
  const { blur } = object;
  const others = targets(props);
  const focus = (id: string) =>
    set(
      "blur.focus",
      id
        ? { kind: "object", objectId: id }
        : { kind: "distance", distance: { v: Math.round(naturalDistance(comp.width)) } },
      "Focus",
    );
  return (
    <>
      <Rows layerId={layer.id} values={values} keys={["lens"]} />
      <Select
        label="Look at"
        value={object.targetId ?? ""}
        options={[["", "None"], ...others]}
        onChange={(id) => set("targetId", id || undefined, "Look at")}
        disabled={disabled}
      />
      <Line label="Lens blur">
        <Toggle
          label="Depth of field"
          value={Boolean(blur)}
          onChange={(v) =>
            set(
              "blur",
              v
                ? {
                    fStop: { v: 2.8 },
                    focus: object.targetId
                      ? { kind: "object", objectId: object.targetId }
                      : {
                          kind: "distance",
                          distance: { v: Math.round(naturalDistance(comp.width)) },
                        },
                  }
                : undefined,
              "Depth of field",
            )
          }
          disabled={disabled}
        />
      </Line>
      {blur ? (
        <>
          <Rows layerId={layer.id} values={values} keys={["blur.fStop"]} />
          <Select
            label="Focus on"
            value={blur.focus.kind === "object" ? blur.focus.objectId : ""}
            options={[["", "Distance"], ...others]}
            onChange={focus}
            disabled={disabled}
          />
          <Rows layerId={layer.id} values={values} keys={["blur.focus.distance"]} />
        </>
      ) : null}
    </>
  );
}

// ── all together ────────────────────────────────────────────────────────────

function Own(props: Props) {
  const { doc, layer, object } = props;
  const { disabled, set, values } = useObject(props);
  const at = { ...props, object };
  switch (object.type) {
    case "text":
      return <TextFields {...at} object={object} />;
    case "vector":
      return (
        <>
          <Select
            label="Drawing"
            value={object.assetId}
            options={Object.values(doc.assets)
              .filter((a) => a.kind === "vector")
              .map((a) => [a.id, a.name] as const)}
            onChange={(id) => set("assetId", id, "Replace drawing")}
            disabled={disabled}
          />
          <Select
            label="Front"
            name="Front colour"
            value={object.frontColor}
            options={[
              ["drawing", "Drawing colours"],
              ["material", "Material colour"],
            ]}
            onChange={(v) => set("frontColor", v, "Front colour")}
            disabled={disabled}
          />
        </>
      );
    case "shape":
      return (
        <>
          <Select
            label="Shape"
            value={object.shape}
            options={SHAPES.map((s) => [s, SHAPE_NAMES[s]] as const)}
            onChange={(v) => set("shape", v, "Shape")}
            disabled={disabled}
          />
          <Rows layerId={layer.id} values={values} keys={["size", "radius"]} />
        </>
      );
    case "plane":
      return (
        <>
          <Rows layerId={layer.id} values={values} keys={["size"]} />
          <PlanePicture {...at} object={object} />
        </>
      );
    case "model":
      return <ModelFields {...at} object={object} />;
    case "light":
      return <LightFields {...at} object={object} />;
    case "camera":
      return <CameraFields {...at} object={object} />;
    default:
      return null;
  }
}

const TITLES: Record<SceneObject["type"], string> = {
  group: "Group",
  text: "Text",
  vector: "Logo",
  shape: "Shape",
  plane: "Plane",
  model: "Model",
  mesh: "Mesh",
  light: "Light",
  camera: "Camera",
};

export function ObjectSection(props: Props) {
  const { layer, object } = props;
  const { values } = useObject(props);
  const solid = object.type !== "group" && object.type !== "light" && object.type !== "camera";
  return (
    <>
      <Section label="Object" title={object.name}>
        <Rows layerId={layer.id} values={values} keys={["position", "rotation", "scale"]} />
      </Section>
      {object.type !== "group" ? (
        <Section label="Object settings" title={TITLES[object.type]}>
          <Own {...props} />
          {solid ? <Shadows {...props} object={object} /> : null}
        </Section>
      ) : null}
      {object.type === "text" || object.type === "vector" ? (
        <>
          <Section label="Materials of object" title="Faces">
            <Slot props={props} label="Front" slot="front" value={object.materials.front} />
            <Look props={props} material={object.materials.front} />
            <Slot
              props={props}
              label="Side"
              slot="side"
              value={object.materials.side}
              none="As front"
            />
            <Slot
              props={props}
              label="Bevel"
              slot="bevel"
              value={object.materials.bevel}
              none="As front"
            />
          </Section>
          <Extrusion {...props} object={object} />
        </>
      ) : null}
      {object.type === "shape" || object.type === "plane" ? (
        <Section label="Materials of object" title="Surface">
          <Slot props={props} label="Material" slot="front" value={object.material} />
          <Look props={props} material={object.material} />
        </Section>
      ) : null}
      {solid ? <Modifiers {...props} object={object} /> : null}
      {solid ? <PhysicsSection {...props} object={object} /> : null}
      {solid ? <MeshSection {...props} object={object} /> : null}
      {object.type === "text" ? <LetterAnimation {...props} object={object} /> : null}
      {object.type !== "light" && object.type !== "camera" ? (
        <Copies {...props} object={object} />
      ) : null}
    </>
  );
}
