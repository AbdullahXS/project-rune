/** How it arrives, answers the pointer and keeps moving, tried out on the element itself. */
import type { MotionSpec, Operation, StyleProps } from "@rune/document";
import { lazy, Suspense, useState } from "react";
import { SliderField } from "../../controls/index.tsx";
import { type MotionKind, PRESETS, playCss, withMotion } from "../../motion/motion-model.ts";
import { useEditor } from "../../store-context.tsx";
import { ElementPreview } from "../ElementPreview.tsx";
import { useStateSets } from "../panels/StatesPanel.tsx";
import {
  applySet,
  currentSet,
  durationOf,
  type StateSet,
  statesFor,
} from "../states/state-model.ts";
import { useStyleCtx } from "../style-context.tsx";
import { Ask, Chips, Custom, PictureChoice, useSend } from "./parts.tsx";
import { RadioGrid } from "./RadioGrid.tsx";

const MotionSection = lazy(() => import("../../motion/MotionSection.tsx"));
const NOTHING: StyleProps = {};
const USUAL = { entrance: 600, hover: 200, loop: 4000 } as const;
const TITLE = {
  entrance: "When it appears",
  hover: "Moves when pointed at",
  loop: "All the time",
} as const;

function Movement({ kind }: { kind: "entrance" | "hover" | "loop" }) {
  const { node, nodes, dna } = useStyleCtx();
  const doc = useEditor((s) => s.doc);
  const send = useSend();
  const now = node.motion?.[kind] as
    | { preset: string; strength?: number; duration?: unknown }
    | undefined;
  const same = nodes.every((n) => n.motion?.[kind]?.preset === now?.preset);
  const write = (patch: Parameters<typeof withMotion>[2], key?: string) =>
    send(
      nodes.map(
        (n): Operation => ({
          type: "node.updateMotion",
          params: { nodeId: n.id, motion: withMotion(n.motion, kind as MotionKind, patch) },
        }),
      ),
      TITLE[kind],
      key && `guided-motion:${nodes.map((n) => n.id).join()}:${kind}:${key}`,
    );
  const ms = now?.duration === undefined ? USUAL[kind] : durationOf(now.duration, dna);
  const pace = Math.round(Math.min(300, Math.max(25, (USUAL[kind] / Math.max(1, ms)) * 100)));
  return (
    <Ask title={TITLE[kind]}>
      <RadioGrid label={TITLE[kind]} className="gd-moods">
        <PictureChoice
          label="Nothing"
          height={52}
          isOn={same && !now}
          onPick={() => write({ preset: null })}
        />
        {PRESETS[kind].map(([preset, label]) => (
          <PictureChoice
            key={preset}
            label={label}
            height={52}
            isOn={same && now?.preset === preset}
            play={playCss(doc, node.id, {
              [kind]: { ...now, preset },
            } as MotionSpec)}
            onPick={() => write({ preset })}
          />
        ))}
      </RadioGrid>
      {now && same ? (
        <>
          {now.preset === "fade" || now.preset === "spin" ? null : (
            <SliderField
              label="Strength"
              value={Math.round((now.strength ?? 1) * 100)}
              min={25}
              max={300}
              step={25}
              format={(v) =>
                v < 75 ? "Gentle" : v <= 125 ? "Normal" : v <= 200 ? "Strong" : "Bold"
              }
              onChange={(v) => write({ strength: v === 100 ? undefined : v / 100 }, "strength")}
            />
          )}
          <SliderField
            label="Pace"
            value={pace}
            min={25}
            max={300}
            step={25}
            format={(v) => (v < 75 ? "Slow" : v <= 125 ? "Normal" : "Quick")}
            onChange={(v) =>
              write(
                { duration: v === 100 ? undefined : Math.round((USUAL[kind] * 100) / v) },
                "pace",
              )
            }
          />
        </>
      ) : null}
    </Ask>
  );
}

/** Try it: the picture answers to the pointer just as the element will. */
function SetPreview({
  set,
  isOn,
  onPick,
}: {
  set: StateSet | null;
  isOn: boolean;
  onPick: () => void;
}) {
  const { node } = useStyleCtx();
  const [state, setState] = useState<"hover" | "pressed" | null>(null);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a picture of the element in a single choice
    <button
      type="button"
      role="radio"
      className="st-cell"
      aria-checked={isOn}
      onClick={onPick}
      onPointerEnter={() => setState("hover")}
      onPointerLeave={() => setState(null)}
      onPointerDown={() => setState("pressed")}
      onPointerUp={() => setState("hover")}
      onFocus={() => setState("hover")}
      onBlur={() => setState(null)}
    >
      <ElementPreview
        nodeId={node.id}
        look={(state && set?.styles[state]) || NOTHING}
        height={52}
      />
      <span>{set?.label ?? "Nothing"}</span>
    </button>
  );
}

function Reaction() {
  const { node, nodes } = useStyleCtx();
  const send = useSend();
  const sets = useStateSets();
  if (nodes.some((n) => statesFor(n.type).length === 0)) return null;
  const now = currentSet(node, sets);
  const none = statesFor(node.type).every((s) => !node.style[s]);
  const pick = (set: StateSet | null) =>
    send(
      nodes.flatMap((n) => applySet(n, set)),
      "States",
    );
  return (
    <Ask title="Changes when pointed at or pressed">
      <RadioGrid label="Reaction" className="gd-moods">
        <SetPreview set={null} isOn={none} onPick={() => pick(null)} />
        {sets.map((set) => (
          <SetPreview key={set.id} set={set} isOn={now === set.id} onPick={() => pick(set)} />
        ))}
      </RadioGrid>
    </Ask>
  );
}

const WHEN = [
  ["entrance", "It appears"],
  ["hover", "Pointed at"],
  ["loop", "Always"],
] as const;
type When = (typeof WHEN)[number][0];
let lastWhen: When = "entrance";

export function MovementStep() {
  const { node, nodes } = useStyleCtx();
  const off = useEditor((s) => s.doc.dna.motion.intensity === "none");
  const send = useSend();
  const [when, setWhen] = useState<When>(lastWhen);
  return (
    <>
      {off ? (
        <p className="gd-note">
          Movement is off in the whole project.{" "}
          <button
            type="button"
            className="ct-text-action"
            onClick={() =>
              send(
                [{ type: "dna.update", params: { motion: { intensity: "subtle" } } }],
                "Movement on",
              )
            }
          >
            Turn it on
          </button>
        </p>
      ) : null}
      <Chips
        label="When"
        value={when}
        options={WHEN}
        onPick={(next) => {
          lastWhen = next;
          setWhen(next);
        }}
      />
      {when === "hover" ? <Reaction /> : null}
      {off ? null : <Movement key={when} kind={when} />}
      {nodes.length === 1 ? (
        <Custom step="movement">
          <Suspense fallback={<p className="hint">Loading…</p>}>
            <MotionSection node={node} />
          </Suspense>
        </Custom>
      ) : null}
    </>
  );
}
