import {
  MATERIAL_LOOKS,
  type Material,
  type MaterialLook,
  type RuneDocument,
} from "@rune/document";
import { ArrowLeft, Copy, Plus, Trash2 } from "lucide-react";
import {
  Header,
  MenuSection,
  MenuTrigger,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
  MenuItem as RacMenuItem,
} from "react-aria-components";
import { IconButton } from "../../ui/primitives.tsx";
import { useSession, useView } from "../context.tsx";
import { setOp } from "../edits.ts";
import { Line, Section, Select, Toggle } from "../inspector/parts.tsx";
import { NumberField } from "../ValueFields.tsx";
import {
  applyLook,
  duplicateMaterial,
  materialUsers,
  newMaterial,
  removeMaterial,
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

const MAPS = [
  ["color", "Colour"],
  ["normal", "Normal"],
  ["roughness", "Roughness"],
  ["metalness", "Metal"],
  ["emissive", "Glow"],
  ["opacity", "Opacity"],
] as const;

const LOOKS = Object.keys(MATERIAL_LOOKS) as MaterialLook[];
const LOOK_GROUPS = [...new Set(LOOKS.map((key) => MATERIAL_LOOKS[key].group))];

/** A menu of the built-in looks, each with its colour. */
function Looks({
  label,
  onPick,
  disabled,
}: {
  label: string;
  onPick: (look: MaterialLook) => void;
  disabled: boolean;
}) {
  return (
    <MenuTrigger>
      <RacButton className="btn btn-small ci-add" aria-label={label} isDisabled={disabled}>
        <Plus size={12} aria-hidden />
        Look
      </RacButton>
      <Popover placement="bottom start" offset={4}>
        <RacMenu className="menu sc-looks">
          {LOOK_GROUPS.map((group) => (
            <MenuSection key={group}>
              <Header>{group}</Header>
              {LOOKS.filter((key) => MATERIAL_LOOKS[key].group === group).map((key) => {
                const { label: name, look } = MATERIAL_LOOKS[key];
                return (
                  <RacMenuItem
                    key={key}
                    id={key}
                    className="menu-item"
                    textValue={name}
                    onAction={() => onPick(key)}
                  >
                    <span className="sc-dot" style={{ background: look.color.v }} aria-hidden />
                    <span>{name}</span>
                  </RacMenuItem>
                );
              })}
            </MenuSection>
          ))}
        </RacMenu>
      </Popover>
    </MenuTrigger>
  );
}

/** Every material of the scene, also those nothing uses. */
export function MaterialList({ layer, scene }: SceneContext) {
  const session = useSession();
  const picked = useView((s) => s.material);
  const show = (material: string) => session.view.getState().set({ material });
  return (
    <Section
      label="Materials"
      title="Materials"
      actions={
        <IconButton
          icon={Plus}
          label="New material"
          isDisabled={Boolean(layer.locked)}
          onPress={() => {
            const made = newMaterial(layer, scene);
            if (made.ops.length && !session.run(made.ops, "New material")) show(made.id);
          }}
        />
      }
    >
      <ul className="sc-materials">
        {Object.values(scene.materials).map((m) => (
          <li key={m.id}>
            <button type="button" aria-pressed={picked === m.id} onClick={() => show(m.id)}>
              <Swatch material={m} />
              <span>{m.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function MaterialSection({
  doc,
  comp,
  layer,
  scene,
  material,
}: SceneContext & { doc: RuneDocument; material: Material }) {
  const session = useSession();
  const disabled = Boolean(layer.locked);
  const at = `material/${material.id}/`;
  const values = valuesUnder(layer, at, disabled);
  const users = materialUsers(scene, material.id);
  const set = (path: string, value: unknown, label: string) =>
    session.run([setOp(comp, layer.id, at + path, value)], label);
  const view = () => session.view.getState();
  const name = material.name;
  return (
    <>
      <Section
        label="Material"
        title={`Material: ${name}`}
        actions={
          <>
            <IconButton
              icon={ArrowLeft}
              label="Back to object"
              onPress={() => view().set({ material: null })}
            />
            <IconButton
              icon={Copy}
              label="Duplicate material"
              isDisabled={disabled}
              onPress={() => {
                const made = duplicateMaterial(layer, scene, material.id);
                if (made.id && !session.run(made.ops, "Duplicate material")) {
                  view().set({ material: made.id });
                }
              }}
            />
            <IconButton
              icon={Trash2}
              label={users.length ? "Delete material (in use)" : "Delete material"}
              isDisabled={disabled || users.length > 0}
              onPress={() => {
                const ops = removeMaterial(layer, scene, material.id);
                if (!session.run(ops, "Delete material")) view().set({ material: null });
              }}
            />
          </>
        }
      >
        <Line label="Name">
          <input
            key={`${material.id}:${name}`}
            className="input"
            aria-label="Material name"
            defaultValue={name}
            maxLength={120}
            readOnly={disabled}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            onBlur={(e) => {
              const next = e.target.value.trim();
              if (next && next !== name) set("name", next, "Rename material");
              else e.target.value = name;
            }}
          />
        </Line>
        <Line label="Preset">
          <Looks
            label="Material look"
            disabled={disabled}
            onPick={(look) => session.run(applyLook(layer, material, look), "Material look")}
          />
        </Line>
        <Rows
          layerId={layer.id}
          values={values}
          keys={[
            "color",
            "metalness",
            "roughness",
            "clearcoat",
            "clearcoatRoughness",
            "opacity",
            "transmission",
          ]}
        />
        {(material.transmission?.v ?? 0) > 0 || material.transmission?.keys ? (
          <>
            <Line label="Refraction">
              <NumberField
                label={`${name} index of refraction`}
                value={material.ior ?? 1.5}
                min={1}
                max={2.5}
                step={0.05}
                disabled={disabled}
                onValue={(v, edit) =>
                  edit.apply([setOp(comp, layer.id, `${at}ior`, v)], `${material.id}:ior`)
                }
              />
            </Line>
            <Rows layerId={layer.id} values={values} keys={["thickness"]} />
          </>
        ) : null}
        <Line label="Glow">
          <Toggle
            label="Glow"
            value={Boolean(material.emissive)}
            onChange={(v) =>
              set(
                "emissive",
                v ? { color: { v: "#ffffff" }, intensity: { v: 4 } } : undefined,
                "Glow",
              )
            }
            disabled={disabled}
          />
        </Line>
        <Rows layerId={layer.id} values={values} keys={["emissive.color", "emissive.intensity"]} />
      </Section>
      <Section label="Maps" title="Maps">
        {MAPS.map(([key, label]) => {
          const texture = material.maps?.[key];
          return (
            <div key={key}>
              <Select
                label={label}
                name={`${label} map`}
                value={pictureValue(texture)}
                options={pictureOptions(doc, comp)}
                onChange={(value) => {
                  const next = pictureFor(doc, value, texture);
                  session.run(
                    [...next.ops, setOp(comp, layer.id, `${at}maps.${key}`, next.texture)],
                    `${label} map`,
                  );
                }}
                disabled={disabled}
              />
              {texture ? (
                <Line label="Repeat">
                  <span className="num-pair">
                    {(["X", "Y"] as const).map((axis, i) => {
                      const repeat = texture.repeat ?? [1, 1];
                      return (
                        <NumberField
                          key={axis}
                          label={`${label} map repeat ${axis}`}
                          value={repeat[i] as number}
                          min={0.001}
                          max={1000}
                          step={0.1}
                          disabled={disabled}
                          onValue={(v, edit) =>
                            edit.apply(
                              [setOp(comp, layer.id, `${at}maps.${key}.repeat`, repeat.with(i, v))],
                              `${material.id}:${key}:repeat`,
                            )
                          }
                        />
                      );
                    })}
                  </span>
                </Line>
              ) : null}
            </div>
          );
        })}
      </Section>
      {users.length ? (
        <Section label="Used by" title="Used by">
          <ul className="sc-materials">
            {users.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  onClick={() => view().set({ objects: [o.id], material: null })}
                >
                  <span>{o.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}
