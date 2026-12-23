import { type Composition, type LayerOf, SELECTOR_SHAPES, type TextAnimator } from "@rune/document";
import { ArrowDown, ArrowUp, Copy, Ellipsis, Plus, Power, RefreshCw, Trash2 } from "lucide-react";
import { Button as RacButton } from "react-aria-components";
import { IconButton, Menu, MenuItem, Segmented } from "../../ui/primitives.tsx";
import { useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import { ANIMATOR_KEYS, ANIMATOR_PROPS, layerProps } from "../properties.ts";
import {
  addAnimator,
  animatorStart,
  duplicateAnimator,
  moveAnimator,
  newSeed,
  removeAnimator,
} from "../type-edits.ts";
import { NumberField } from "../ValueFields.tsx";
import { Line, PropLine, Section, Select, Toggle } from "./parts.tsx";

const SHAPE_NAMES: Record<(typeof SELECTOR_SHAPES)[number], string> = {
  square: "Square",
  "ramp-up": "Ramp up",
  "ramp-down": "Ramp down",
  triangle: "Triangle",
  round: "Round",
  smooth: "Smooth",
};

function Animator({
  comp,
  layer,
  animator,
  index,
}: {
  comp: Composition;
  layer: LayerOf<"text">;
  animator: TextAnimator;
  index: number;
}) {
  const session = useSession();
  const locked = Boolean(layer.locked);
  const at = `props.animators.${animator.id}`;
  const s = animator.selector;
  const name = animator.name;
  const set = (path: string, value: unknown, label: string, coalesce?: string) =>
    session.run([setOp(comp, layer.id, `${at}.${path}`, value)], label, coalesce);
  const props = layerProps(layer).filter((p) => p.path.startsWith(`${at}.`));
  const missing = ANIMATOR_KEYS.filter((k) => !animator[k]);
  const count = layer.props.animators?.length ?? 0;

  return (
    <fieldset className="ci-item ci-animator" data-off={animator.off || undefined}>
      <legend className="sr-only">{name}</legend>
      <div className="ci-item-head">
        <IconButton
          icon={Power}
          label={`${name} on`}
          aria-pressed={!animator.off}
          isDisabled={locked}
          onPress={() => set("off", animator.off ? undefined : true, "Animator switch")}
        />
        <input
          key={name}
          className="input ci-name"
          aria-label={`${name} name`}
          defaultValue={name}
          maxLength={120}
          readOnly={locked}
          onBlur={(e) => {
            const next = e.target.value.trim();
            if (next && next !== name) set("name", next, "Rename animator");
            else e.target.value = name;
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <Menu
          trigger={
            <RacButton
              className="btn btn-icon btn-small"
              aria-label={`${name} actions`}
              isDisabled={locked}
            >
              <Ellipsis size={14} aria-hidden />
            </RacButton>
          }
        >
          <MenuItem
            id="up"
            icon={ArrowUp}
            isDisabled={index === 0}
            onAction={() =>
              session.run(moveAnimator(comp, layer, animator.id, -1), "Reorder animators")
            }
          >
            Move up
          </MenuItem>
          <MenuItem
            id="down"
            icon={ArrowDown}
            isDisabled={index === count - 1}
            onAction={() =>
              session.run(moveAnimator(comp, layer, animator.id, 1), "Reorder animators")
            }
          >
            Move down
          </MenuItem>
          <MenuItem
            id="duplicate"
            icon={Copy}
            isDisabled={count >= 32}
            onAction={() =>
              session.run(duplicateAnimator(comp, layer, animator.id), "Duplicate animator")
            }
          >
            Duplicate
          </MenuItem>
          <MenuItem
            id="delete"
            icon={Trash2}
            onAction={() =>
              session.run(removeAnimator(comp, layer, animator.id), "Delete animator")
            }
          >
            Delete
          </MenuItem>
        </Menu>
      </div>
      <Line label="Affects">
        <Segmented<"letter" | "word" | "line">
          label={`${name} unit`}
          value={s.unit}
          onChange={(v) => set("selector.unit", v, "Selector unit")}
          options={[
            { id: "letter", label: "Letters" },
            { id: "word", label: "Words" },
            { id: "line", label: "Lines" },
          ]}
        />
      </Line>
      <Select
        label="Shape"
        name={`${name} shape`}
        value={s.shape}
        options={SELECTOR_SHAPES.map((v) => [v, SHAPE_NAMES[v]] as const)}
        onChange={(v) => set("selector.shape", v, "Selector shape")}
        disabled={locked}
      />
      {props
        .filter((p) => p.path.startsWith(`${at}.selector.`))
        .map((p) => (
          <PropLine key={p.path} layerId={layer.id} prop={p} />
        ))}
      <Line label="Shuffle">
        <Toggle
          label={`${name} shuffle`}
          value={s.shuffle !== undefined}
          onChange={(v) => set("selector.shuffle", v ? 1 : undefined, "Shuffle")}
          disabled={locked}
        />
        {s.shuffle !== undefined ? (
          <IconButton
            icon={RefreshCw}
            label={`${name} new order`}
            isDisabled={locked}
            onPress={() => set("selector.shuffle", newSeed(s.shuffle), "New order")}
          />
        ) : null}
      </Line>
      <Line label="Wiggle">
        <Toggle
          label={`${name} wiggle`}
          value={Boolean(s.wiggle)}
          onChange={(v) => set("selector.wiggle", v ? { speed: 2, seed: 1 } : undefined, "Wiggle")}
          disabled={locked}
        />
        {s.wiggle ? (
          <NumberField
            label={`${name} wiggle speed`}
            value={s.wiggle.speed}
            min={0}
            max={60}
            step={0.1}
            unit="/s"
            disabled={locked}
            onValue={(v, edit) =>
              edit.apply(
                [setOp(comp, layer.id, `${at}.selector.wiggle.speed`, v)],
                `${animator.id}:speed`,
              )
            }
          />
        ) : null}
      </Line>
      {props
        .filter((p) => !p.path.startsWith(`${at}.selector.`))
        .map((p) => (
          <PropLine
            key={p.path}
            layerId={layer.id}
            prop={p}
            onRemove={
              locked
                ? undefined
                : () => set(p.path.slice(at.length + 1), undefined, `Remove ${p.label}`)
            }
          />
        ))}
      {missing.length ? (
        <Line label="">
          <Menu
            trigger={
              <RacButton
                className="btn btn-small ci-add"
                aria-label={`Add property to ${name}`}
                isDisabled={locked}
              >
                <Plus size={12} aria-hidden />
                Property
              </RacButton>
            }
          >
            {missing.map((key) => (
              <MenuItem
                key={key}
                id={key}
                onAction={() =>
                  set(key, animatorStart(key, layer.props.size.v), "Add animator property")
                }
              >
                {ANIMATOR_PROPS[key].label}
              </MenuItem>
            ))}
          </Menu>
        </Line>
      ) : null}
    </fieldset>
  );
}

export function Animators({ comp, layer }: { comp: Composition; layer: LayerOf<"text"> }) {
  const session = useSession();
  const list = layer.props.animators ?? [];
  return (
    <Section
      label="Animators"
      title="Animators"
      actions={
        <Menu
          trigger={
            <RacButton
              className="btn btn-icon btn-small"
              aria-label="Add animator"
              isDisabled={Boolean(layer.locked) || list.length >= 32}
            >
              <Plus size={14} aria-hidden />
            </RacButton>
          }
        >
          {ANIMATOR_KEYS.map((key) => (
            <MenuItem
              key={key}
              id={key}
              onAction={() =>
                session.run(
                  addAnimator(session.comp(), layer, key, layer.props.size.v).ops,
                  "Add animator",
                )
              }
            >
              {ANIMATOR_PROPS[key].label}
            </MenuItem>
          ))}
        </Menu>
      }
    >
      {list.map((a, i) => (
        <Animator key={a.id} comp={comp} layer={layer} animator={a} index={i} />
      ))}
    </Section>
  );
}
