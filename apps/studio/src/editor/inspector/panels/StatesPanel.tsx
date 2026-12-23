/** The element in every state side by side: press one to edit it, or start from a ready-made set. */
import {
  isTokenRef,
  type RuneNode,
  resolveToken,
  type StyleProps,
  type StyleState,
} from "@rune/document";
import { Copy, Ellipsis, RotateCcw } from "lucide-react";
import { useMemo } from "react";
import { Button as RacButton } from "react-aria-components";
import { Menu, MenuItem } from "../../../ui/primitives.tsx";
import { NumberField, PanelSection, PopoverButton, Row } from "../../controls/index.tsx";
import { contentOf } from "../../node-meta.tsx";
import { useEditorStore } from "../../store-context.tsx";
import { ElementPreview } from "../ElementPreview.tsx";
import { toHex } from "../effective.ts";
import { behindElement, liveElement } from "../live-element.ts";
import {
  applySet,
  type Curve,
  currentSet,
  curveOf,
  durationOf,
  type Look,
  replaceTarget,
  STATE_LABEL,
  type StateSet,
  stateSets,
  statesFor,
  type Transition,
  transitionOf,
} from "../states/state-model.ts";
import { type StyleCtx, useStyleCtx } from "../style-context.tsx";
import { hasStates, resolveStyleValue, resolveTarget } from "../style-target.ts";
import { parseNumber, stepNumber } from "../units.ts";
import { CurveEditor } from "./CurveEditor.tsx";
import { Differences } from "./Differences.tsx";

const NOTHING: StyleProps = {};

/** The colours the canvas shows, with the state being edited left out of them. */
export function lookOf(ctx: StyleCtx, node: RuneNode): Look {
  const live = liveElement(node.id);
  const css = live?.ownerDocument.defaultView?.getComputedStyle(live);
  const accent = Object.values(ctx.dna.color).find((c) => c.role === "accent")?.value ?? "#3D5AFE";
  // The design says it first: the canvas may still be fading from the colour before.
  const read = (key: "backgroundColor" | "color", name: string) => {
    const under = resolveTarget(ctx.viewport, null);
    const { value } = resolveStyleValue(node.style, key, under, ctx.viewport);
    const own = isTokenRef(value) ? resolveToken(ctx.dna, value.token) : value;
    const said = typeof own === "object" && own ? (own as { value?: unknown }).value : own;
    return typeof said === "string" ? said : toHex(css?.getPropertyValue(name) ?? "");
  };
  const fill = read("backgroundColor", "background-color");
  return {
    fill: fill && fill !== "transparent" ? fill : null,
    text: read("color", "color") ?? "#111111",
    behind: (live && toHex(behindElement(live))) || "#ffffff",
    accent,
    hasText: contentOf(node).trim() !== "" || node.children.length > 0,
  };
}

/** Sets made from the element's own colours. They stay the same while a state is being edited. */
export function useStateSets(): StateSet[] {
  const ctx = useStyleCtx();
  const { node, dna, state } = ctx;
  const key = state ? "kept" : JSON.stringify([node.style.base, ctx.effective("color")]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the colours read
  return useMemo(
    () => stateSets(lookOf(ctx, node), statesFor(node.type)),
    [node.id, node.type, dna, key],
  );
}

export function StatesPanel() {
  const ctx = useStyleCtx();
  const store = useEditorStore();
  const { node, nodes, state } = ctx;
  const states = statesFor(node.type).filter((s) =>
    nodes.every((n) => statesFor(n.type).includes(s)),
  );
  const sets = useStateSets();
  const dispatch = (ops: ReturnType<typeof applySet>, label: string) => {
    if (ops.length > 0) store.getState().dispatch(ops, { label });
  };
  const copyTo = (to: StyleState) =>
    dispatch(
      nodes.flatMap((n) => replaceTarget(n, to, (state ? n.style[state] : undefined) ?? {}) ?? []),
      `Copy to ${STATE_LABEL[to]}`,
    );
  if (states.length === 0) return null;
  const isDisabled = nodes.every((n) => n.type === "button" && n.props.disabled);
  return (
    <PanelSection
      id="states"
      title="States"
      actions={
        <Menu
          trigger={
            <RacButton className="ct-icon" aria-label="State actions">
              <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
            </RacButton>
          }
        >
          {state
            ? states
                .filter((s) => s !== state)
                .map((s) => (
                  <MenuItem key={s} id={s} icon={Copy} onAction={() => copyTo(s)}>
                    {`Copy to ${STATE_LABEL[s]}`}
                  </MenuItem>
                ))
            : null}
          <MenuItem
            id="clear"
            icon={RotateCcw}
            isDisabled={!nodes.some((n) => hasStates(n.style))}
            onAction={() =>
              dispatch(
                nodes.flatMap((n) => applySet(n, null)),
                "Remove states",
              )
            }
          >
            Remove all states
          </MenuItem>
        </Menu>
      }
    >
      <div className="st-strip" role="radiogroup" aria-label="State">
        {[null, ...states].map((s) => (
          // biome-ignore lint/a11y/useSemanticElements: a picture of the element in a single choice
          <button
            key={s ?? "normal"}
            type="button"
            role="radio"
            className="st-cell"
            aria-checked={s === state}
            data-own={s && Object.keys(node.style[s] ?? {}).length > 0 ? "" : undefined}
            onClick={() => ctx.editState(s)}
          >
            <ElementPreview
              nodeId={node.id}
              look={(s && node.style[s]) || NOTHING}
              height={states.length > 2 ? 40 : 48}
            />
            <span>{STATE_LABEL[s ?? "normal"]}</span>
          </button>
        ))}
      </div>
      {state ? (
        <Differences target={state} />
      ) : (
        <Sets
          sets={sets}
          apply={(set) =>
            dispatch(
              nodes.flatMap((n) => applySet(n, set)),
              "States",
            )
          }
        />
      )}
      {state === "disabled" ? (
        <label className="si-check">
          <input
            type="checkbox"
            checked={isDisabled}
            onChange={(e) =>
              dispatch(
                nodes.map((n) => ({
                  type: "node.updateProps",
                  params: {
                    nodeId: n.id,
                    ...(e.target.checked ? { props: { disabled: true } } : { unset: ["disabled"] }),
                  },
                })),
                "Disabled",
              )
            }
          />
          Switched off on the page
        </label>
      ) : null}
      <TransitionRow />
    </PanelSection>
  );
}

function Sets({ sets, apply }: { sets: StateSet[]; apply: (set: StateSet | null) => void }) {
  const { node } = useStyleCtx();
  const now = currentSet(node, sets);
  return (
    <Row label="Ready-made">
      <div className="st-sets" role="radiogroup" aria-label="Ready-made states">
        {sets.map((set) => (
          // biome-ignore lint/a11y/useSemanticElements: a picture of the element in a single choice
          <button
            key={set.id}
            type="button"
            role="radio"
            className="st-cell"
            aria-checked={now === set.id}
            onClick={() => apply(now === set.id ? null : set)}
          >
            <ElementPreview nodeId={node.id} look={set.styles.hover ?? NOTHING} height={36} />
            <span>{set.label}</span>
          </button>
        ))}
      </div>
    </Row>
  );
}

// ── transition ────────────────────────────────────────────────────────────────

const TIME = { min: 0, max: 10000, int: true };
const CURVES: { id: string; label: string; value: Curve }[] = [
  { id: "smooth", label: "Smooth", value: [0.2, 0, 0, 1] },
  { id: "soft", label: "Soft", value: [0.42, 0, 0.58, 1] },
  { id: "quick", label: "Quick start", value: [0.16, 1, 0.3, 1] },
  { id: "bounce", label: "Bounce", value: [0.34, 1.4, 0.64, 1] },
  { id: "even", label: "Even", value: [0, 0, 1, 1] },
];

const sketch = ([x1, y1, x2, y2]: Curve) =>
  `M1 13C${1 + x1 * 14} ${13 - y1 * 11} ${1 + x2 * 14} ${13 - y2 * 11} 15 2`;

/** How long the change takes and how it speeds up; it belongs to the element, not to one state. */
export function TransitionRow() {
  const { nodes, node, dna } = useStyleCtx();
  const store = useEditorStore();
  const list = (node.style.base.transition ?? []) as Transition[];
  const first = list[0];
  const duration = first ? durationOf(first.duration, dna) : 0;
  const curve = curveOf(first?.easing, dna);
  const write = (next: Transition[] | null) =>
    store.getState().dispatch(
      nodes.map((n) => ({
        type: "node.updateStyle",
        params: {
          nodeId: n.id,
          target: "base",
          ...(next ? { set: { transition: next } } : { unset: ["transition"] }),
        },
      })),
      { label: "Transition", coalesceKey: `transition:${nodes.map((n) => n.id)}` },
    );
  const known = CURVES.find((c) => c.value.join() === curve.join());
  return (
    <Row label="Transition">
      <NumberField<number>
        label="Transition duration"
        unit="ms"
        value={duration}
        inputMode="decimal"
        toText={String}
        parse={(t) => parseNumber(t, TIME)}
        step={(t, d, s) => stepNumber(t || "0", d, s, 10, TIME)}
        presets={[
          { id: "0", label: "None", value: 0 },
          ...Object.entries(dna.duration).map(([key, value]) => ({
            id: key,
            label: key,
            hint: `${value} ms`,
            value,
          })),
        ]}
        onCommit={(v) => write(v ? transitionOf(v, curve) : null)}
      />
      <PopoverButton
        label={`Curve: ${known?.label ?? "Custom"}`}
        width={236}
        button={
          <>
            <svg className="cv-mini" viewBox="0 0 16 15" aria-hidden="true">
              <path d={sketch(curve)} />
            </svg>
            {known?.label ?? "Custom"}
          </>
        }
      >
        <CurveEditor value={curve} onChange={(c) => write(transitionOf(duration || 180, c))} />
        <div className="cv-list">
          {CURVES.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={known?.id === c.id}
              onClick={() => write(transitionOf(duration || 180, c.value))}
            >
              <svg className="cv-mini" viewBox="0 0 16 15" aria-hidden="true">
                <path d={sketch(c.value)} />
              </svg>
              {c.label}
            </button>
          ))}
        </div>
      </PopoverButton>
    </Row>
  );
}
