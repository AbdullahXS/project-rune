import {
  type Composition,
  type CurvePoints,
  createEffect,
  EFFECTS,
  type Layer,
} from "@rune/document";
import { ArrowDown, ArrowUp, Ellipsis, Power, Trash2 } from "lucide-react";
import { Button as RacButton } from "react-aria-components";
import { IconButton, Menu, MenuItem } from "../../ui/primitives.tsx";
import { CurveField } from "../CurveField.tsx";
import { useSession, useStillTime } from "../context.tsx";
import { setOp } from "../edits.ts";
import { LookField } from "../film/LookField.tsx";
import { effectParams, layerProps } from "../properties.ts";
import { EffectPicker } from "./EffectPicker.tsx";
import { Line, PropLine, Section } from "./parts.tsx";

const CHOICES: Record<string, string> = {
  radial: "Radial",
  linear: "Linear",
  color: "Colour",
  ink: "Ink",
};

export function Effects({ comp, layer }: { comp: Composition; layer: Layer }) {
  const session = useSession();
  useStillTime();
  const set = (path: string, value: unknown, label: string) =>
    session.run([setOp(comp, layer.id, path, value)], label);
  const props = layerProps(layer);
  const move = (index: number, by: number) => {
    const list = [...layer.effects];
    const [one] = list.splice(index, 1);
    if (one) list.splice(index + by, 0, one);
    set("effects", list, "Reorder effects");
  };
  return (
    <Section
      label="Effects"
      title="Effects"
      folded={layer.type === "scene" && !layer.effects.length}
      actions={
        <EffectPicker
          disabled={Boolean(layer.locked)}
          onPick={(type) =>
            set("effects", [...layer.effects, createEffect(type)], `Add ${EFFECTS[type].label}`)
          }
        />
      }
    >
      {layer.effects.map((effect, i) => {
        const name = EFFECTS[effect.type].label;
        const at = `effects.${effect.id}`;
        return (
          <div key={effect.id} className="ci-item" data-off={effect.off || undefined}>
            <div className="ci-item-head">
              <IconButton
                icon={Power}
                label={`${name} on`}
                aria-pressed={!effect.off}
                isDisabled={Boolean(layer.locked)}
                onPress={() => set(`${at}.off`, effect.off ? undefined : true, "Effect switch")}
              />
              <span className="ci-item-name">{name}</span>
              <Menu
                trigger={
                  <RacButton
                    className="btn btn-icon btn-small"
                    aria-label={`${name} actions`}
                    isDisabled={Boolean(layer.locked)}
                  >
                    <Ellipsis size={14} aria-hidden />
                  </RacButton>
                }
              >
                <MenuItem id="up" icon={ArrowUp} isDisabled={i === 0} onAction={() => move(i, -1)}>
                  Move up
                </MenuItem>
                <MenuItem
                  id="down"
                  icon={ArrowDown}
                  isDisabled={i === layer.effects.length - 1}
                  onAction={() => move(i, 1)}
                >
                  Move down
                </MenuItem>
                <MenuItem
                  id="delete"
                  icon={Trash2}
                  onAction={() => set(at, undefined, "Delete effect")}
                >
                  Delete
                </MenuItem>
              </Menu>
            </div>
            {effectParams(effect).map(([key, spec, value]) => {
              const path = `${at}.params.${key}`;
              if (spec.kind === "choice") {
                return (
                  <Line key={key} label={spec.label}>
                    <select
                      className="input"
                      aria-label={`${name} ${spec.label}`}
                      value={(value as string | undefined) ?? spec.default}
                      disabled={layer.locked}
                      onChange={(e) => set(path, e.target.value, spec.label)}
                    >
                      {spec.options.map((o) => (
                        <option key={o} value={o}>
                          {CHOICES[o] ?? o}
                        </option>
                      ))}
                    </select>
                  </Line>
                );
              }
              if (spec.kind === "asset") {
                return <LookField key={key} layer={layer} path={path} assetId={value as string} />;
              }
              if (spec.kind === "curve") {
                return (
                  <Line key={key} label={spec.label}>
                    <CurveField
                      label={`${name} ${spec.label}`}
                      points={
                        (value as CurvePoints | undefined) ?? [
                          [0, 0],
                          [1, 1],
                        ]
                      }
                      onValue={(next) => [setOp(session.comp(), layer.id, path, next)]}
                    />
                  </Line>
                );
              }
              const prop = props.find((p) => p.path === path);
              return prop ? <PropLine key={key} layerId={layer.id} prop={prop} /> : null;
            })}
          </div>
        );
      })}
    </Section>
  );
}
