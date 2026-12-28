import {
  type Composition,
  type Layer,
  type RuneDocument,
  TRANSITION_KINDS,
  TRANSITIONS,
  type TransitionIn,
  type TransitionKind,
} from "@rune/document";
import { EASINGS, type EasingName, transitionFrom, transitionSpans } from "@rune/motion";
import { useSession } from "../context.tsx";
import { Line, Section, Select } from "../inspector/parts.tsx";
import { ColorField, NumberField } from "../ValueFields.tsx";
import type { Edge } from "./cut.ts";
import {
  curveOf,
  curveValue,
  edgeTransition,
  setTransition,
  setTransitionValue,
  shortfall,
} from "./transitions.ts";

const WAYS: readonly (readonly [string, string])[] = [
  ["0", "To the right"],
  ["180", "To the left"],
  ["90", "Down"],
  ["-90", "Up"],
];

function EdgeSettings({
  doc,
  comp,
  layer,
  edge,
}: {
  doc: RuneDocument;
  comp: Composition;
  layer: Layer;
  edge: Edge;
}) {
  const session = useSession();
  const at = edgeTransition(comp, layer, edge);
  const name = edge === "start" ? "Start" : "End";
  const sound = layer.type === "audio";
  const kinds = sound ? (["dissolve"] as const) : TRANSITION_KINDS;
  const head = (
    <Select
      label={name}
      name={`${name} transition`}
      value={at?.settings.kind ?? ""}
      disabled={layer.locked}
      options={[
        ["", "None"],
        ...kinds.map((k) => [k, sound ? "Crossfade" : TRANSITIONS[k].label] as const),
      ]}
      onChange={(v) =>
        session.run(
          setTransition(comp, layer, edge, (v || null) as TransitionKind | null),
          v ? "Transition" : "Remove transition",
        )
      }
    />
  );
  if (!at) return head;
  const { settings } = at;
  const uses: readonly string[] = TRANSITIONS[settings.kind].uses;
  const set = (key: Parameters<typeof setTransitionValue>[2], value: unknown) =>
    setTransitionValue(session.comp(), at, key, value);
  const joined = at.path === "transitionIn" && transitionFrom(comp, at.owner) !== null;
  const id = `${at.owner.id}:${at.path}`;
  const angle = String(settings.angle ?? 0);
  const span = transitionSpans(comp).find(
    (s) => s.owner.id === at.owner.id && s.settings === settings,
  );
  const short = span ? shortfall(doc, span) : { from: 0, to: 0 };
  return (
    <>
      {head}
      <Line label="Length">
        <NumberField
          label={`${name} transition length`}
          value={settings.duration}
          min={1 / comp.fps}
          max={600}
          unit="s"
          step={0.1}
          disabled={Boolean(at.owner.locked)}
          onValue={(v, edit) => edit.apply(set("duration", v), `${id}:duration`)}
        />
      </Line>
      {joined ? (
        <Select
          label="At the cut"
          name={`${name} transition alignment`}
          value={(settings as TransitionIn).align ?? "center"}
          options={[
            ["center", "Centred"],
            ["start", "Starts there"],
            ["end", "Ends there"],
          ]}
          onChange={(v) => session.run(set("align", v), "Transition")}
        />
      ) : null}
      {sound ? null : (
        <Select
          label="Curve"
          name={`${name} transition curve`}
          value={curveOf(settings)}
          options={[
            ...(Object.keys(EASINGS) as EasingName[]).map((k) => [k, EASINGS[k].label] as const),
            ...(curveOf(settings) === "custom" ? [["custom", "Custom"] as const] : []),
          ]}
          onChange={(v) => {
            if (v !== "custom") session.run(set("ease", curveValue(v as EasingName)), "Transition");
          }}
        />
      )}
      {uses.includes("color") ? (
        <Line label="Colour">
          <ColorField
            label={`${name} transition colour`}
            value={settings.color ?? "#000000"}
            onValue={(v, edit) => edit.apply(set("color", v), `${id}:color`)}
          />
        </Line>
      ) : null}
      {uses.includes("angle") ? (
        <>
          <Select
            label="Direction"
            name={`${name} transition direction`}
            value={WAYS.some(([v]) => v === angle) ? angle : "custom"}
            options={[...WAYS, ["custom", "Custom"]]}
            onChange={(v) =>
              session.run(set("angle", v === "custom" ? 45 : Number(v)), "Transition")
            }
          />
          {WAYS.some(([v]) => v === angle) ? null : (
            <Line label="Angle">
              <NumberField
                label={`${name} transition angle`}
                value={settings.angle ?? 0}
                min={-3600}
                max={3600}
                unit="°"
                onValue={(v, edit) => edit.apply(set("angle", v), `${id}:angle`)}
              />
            </Line>
          )}
        </>
      ) : null}
      {uses.includes("softness") ? (
        <Line label="Soft edge">
          <NumberField
            label={`${name} transition soft edge`}
            value={settings.softness ?? 0}
            min={0}
            max={1}
            scale={100}
            unit="%"
            onValue={(v, edit) => edit.apply(set("softness", v), `${id}:softness`)}
          />
        </Line>
      ) : null}
      {short.from || short.to ? (
        <p className="film-note" role="note">
          {`Footage ends ${(short.from || short.to).toFixed(2)} s too soon: a still fills it`}
        </p>
      ) : null}
    </>
  );
}

export function TransitionSection(props: { doc: RuneDocument; comp: Composition; layer: Layer }) {
  const { layer } = props;
  return (
    <Section
      label="Transitions"
      title="Transitions"
      folded={layer.type === "scene" && !layer.transitionIn && !layer.transitionOut}
    >
      <EdgeSettings {...props} edge="start" />
      <EdgeSettings {...props} edge="end" />
    </Section>
  );
}
