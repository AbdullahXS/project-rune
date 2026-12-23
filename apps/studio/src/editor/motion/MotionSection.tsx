import { motionPreview } from "@rune/compiler";
import { isTokenRef, type MotionSpec, type RuneNode } from "@rune/document";
import { Gauge, ListOrdered, Play, Timer } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { IconAction, NumberField, PanelSection, Row, SliderField } from "../controls/index.tsx";
import { durationOf } from "../inspector/states/state-model.ts";
import { parseNumber, stepNumber } from "../inspector/units.ts";
import { PickField } from "../inspector/value-fields.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import {
  canPreview,
  EASINGS,
  KIND_LABEL,
  type MotionKind,
  PRESETS,
  withMotion,
} from "./motion-model.ts";
import "./motion.css";

const query = "(prefers-reduced-motion: reduce)";
function useReducedMotion() {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia?.(query);
      media?.addEventListener("change", notify);
      return () => media?.removeEventListener("change", notify);
    },
    () => window.matchMedia?.(query).matches ?? false,
  );
}

const TIME = { min: 0, max: 5000, int: true };
const INTENSITY = [
  { id: "none", label: "Off" },
  { id: "subtle", label: "Subtle" },
  { id: "expressive", label: "Expressive" },
] as const;

export default function MotionSection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const reduced = useReducedMotion();
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => stop.current(), []);

  const motion = node.motion ?? {};
  const intensity = doc.dna.motion.intensity;

  const apply = (kind: MotionKind, patch: Record<string, unknown>, coalesce?: string) => {
    const next = withMotion(node.motion, kind, patch);
    const r = store
      .getState()
      .dispatch([{ type: "node.updateMotion", params: { nodeId: node.id, motion: next } }], {
        label: "Change motion",
        ...(coalesce && { coalesceKey: `motion:${node.id}:${coalesce}` }),
      });
    setError(r.ok ? null : r.error.message);
  };

  const preview = () => {
    stop.current();
    const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Page preview"]');
    const target = frame?.contentDocument;
    if (!target) return;
    const { css, durationMs } = motionPreview(store.getState().doc, [node.id]);
    if (!css) return;
    const style = target.createElement("style");
    style.dataset.runeMotionPreview = "";
    style.textContent = css;
    target.head.append(style);
    setPlaying(true);
    const timer = setTimeout(() => stop.current(), durationMs + 50);
    stop.current = () => {
      clearTimeout(timer);
      style.remove();
      setPlaying(false);
    };
  };

  const time = (kind: MotionKind, field: "delay" | "stagger", label: string, max: number) => {
    const value = (motion[kind] as Record<string, number | undefined> | undefined)?.[field];
    const rules = { ...TIME, max };
    return (
      <NumberField<number>
        label={label}
        icon={field === "delay" ? Timer : ListOrdered}
        unit="ms"
        value={value}
        effective="0"
        inputMode="decimal"
        toText={String}
        parse={(t) => parseNumber(t, rules)}
        step={(t, d, s) => stepNumber(t || "0", d, s, 50, rules)}
        onCommit={(v) => apply(kind, { [field]: v }, field)}
      />
    );
  };

  const speed = (kind: MotionKind, value: unknown) => {
    const tokens = Object.entries(doc.dna.duration);
    const ms = typeof value === "number" ? value : durationOf(value, doc.dna);
    return (
      <NumberField<number>
        label="Duration"
        icon={Gauge}
        unit="ms"
        value={value === undefined ? undefined : ms}
        effective="Default"
        inputMode="decimal"
        toText={String}
        parse={(t) => parseNumber(t, { ...TIME, max: 10000 })}
        step={(t, d, s) => stepNumber(t || "400", d, s, 50, { ...TIME, max: 10000 })}
        presets={tokens.map(([key, v]) => ({ id: key, label: key, hint: `${v} ms`, value: v }))}
        onReset={
          value === undefined ? undefined : () => apply(kind, { duration: undefined }, "duration")
        }
        onCommit={(v) => apply(kind, { duration: v }, "duration")}
      />
    );
  };

  const ease = (kind: MotionKind, value: unknown) => {
    const tokens = Object.keys(doc.dna.easing);
    const options = [
      { id: "", label: "Default" },
      ...tokens.map((key) => ({ id: `easing.${key}`, label: key })),
      ...EASINGS.map(([id, label]) => ({ id: id as string, label: label as string })),
    ];
    const now = isTokenRef(value) ? value.token : ((value as string | undefined) ?? "");
    return (
      <PickField
        label="Curve"
        value={now}
        options={options}
        onChange={(v) =>
          apply(kind, {
            easing: v === "" ? undefined : v.startsWith("easing.") ? { token: v } : v,
          })
        }
      />
    );
  };

  const effect = (kind: MotionKind) => {
    const spec = motion[kind] as Record<string, unknown> | undefined;
    return (
      <div key={kind} className="motion-effect">
        <Row label={KIND_LABEL[kind]}>
          <PickField
            label={KIND_LABEL[kind]}
            value={(spec?.preset as string | undefined) ?? ""}
            options={[
              { id: "", label: "None" },
              ...PRESETS[kind].map(([id, label]) => ({ id: id as string, label: label as string })),
            ]}
            onChange={(v) => apply(kind, { preset: v || null })}
          />
        </Row>
        {spec && kind !== "scroll" ? (
          <Row>
            {speed(kind, spec.duration)}
            {kind === "loop" ? null : ease(kind, spec.easing)}
          </Row>
        ) : null}
        {spec && kind === "entrance" ? (
          <Row>
            {time(kind, "delay", "Delay", 5000)}
            {node.children.length > 1 ? time(kind, "stagger", "Stagger", 1000) : null}
          </Row>
        ) : null}
        {spec && kind === "scroll" ? (
          <SliderField
            label="Strength"
            value={Math.round((motion.scroll?.intensity ?? 0.5) * 100)}
            min={0}
            max={100}
            step={5}
            format={(v) => `${v}%`}
            onChange={(v) => apply(kind, { intensity: v / 100 }, "intensity")}
          />
        ) : null}
      </div>
    );
  };

  return (
    <PanelSection
      id="motion"
      title="Motion"
      startOpen={false}
      summary={Object.keys(motion).length > 0 ? `${Object.keys(motion).length} on` : undefined}
      actions={
        <IconAction
          label={playing ? "Playing" : "Preview motion"}
          icon={Play}
          isDisabled={intensity === "none" || !canPreview(doc, node.id)}
          onPress={preview}
        />
      }
    >
      {(Object.keys(PRESETS) as (keyof MotionSpec)[]).map(effect)}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <Row label="In the whole project">
        <PickField
          label="Motion in the whole project"
          value={intensity}
          options={INTENSITY}
          onChange={(v) => {
            const r = store
              .getState()
              .dispatch([{ type: "dna.update", params: { motion: { intensity: v } } }], {
                label: "Motion intensity",
              });
            setError(r.ok ? null : r.error.message);
          }}
        />
      </Row>
      {reduced ? (
        <p className="hint" role="note">
          Your reduced motion setting keeps previews still.
        </p>
      ) : null}
    </PanelSection>
  );
}
