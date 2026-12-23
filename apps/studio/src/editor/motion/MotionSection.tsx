import { motionPreview } from "@rune/compiler";
import type { MotionSpec, RuneNode } from "@rune/document";
import { Play } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../../ui/primitives.tsx";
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

type Token = { token: string };
const tokenValue = (v: unknown) =>
  typeof v === "object" && v ? (v as Token).token : v === undefined ? "" : String(v);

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

  const number = (
    kind: MotionKind,
    field: string,
    label: string,
    value: number | undefined,
    max: number,
  ) => (
    <label className="motion-field">
      <span>{label}</span>
      <input
        className="input"
        type="number"
        min={0}
        max={max}
        step={50}
        value={value ?? ""}
        placeholder="0"
        onChange={(e) => {
          const n = Math.min(max, Math.max(0, Math.round(Number(e.target.value))));
          apply(kind, { [field]: e.target.value === "" ? undefined : n }, field);
        }}
      />
    </label>
  );

  const tokenSelect = (
    kind: MotionKind,
    field: "duration" | "easing",
    label: string,
    value: unknown,
  ) => {
    const tokens = Object.entries(doc.dna[field]) as [string, unknown][];
    return (
      <label className="motion-field">
        <span>{label}</span>
        <select
          className="input"
          value={tokenValue(value)}
          onChange={(e) => {
            const v = e.target.value;
            const keyword = EASINGS.some(([id]) => id === v);
            apply(kind, { [field]: v === "" ? undefined : keyword ? v : { token: v } });
          }}
        >
          <option value="">Default</option>
          {tokens.map(([key, v]) => (
            <option key={key} value={`${field}.${key}`}>
              {field === "duration" ? `${key} (${v}ms)` : key}
            </option>
          ))}
          {field === "easing"
            ? EASINGS.map(([id, text]) => (
                <option key={id} value={id}>
                  {text}
                </option>
              ))
            : null}
          {typeof value === "number" ? <option value={value}>{value}ms</option> : null}
        </select>
      </label>
    );
  };

  const effect = (kind: MotionKind) => {
    const spec = motion[kind] as Record<string, unknown> | undefined;
    return (
      <div key={kind} className="motion-effect">
        <label className="motion-field motion-wide">
          <span>{KIND_LABEL[kind]}</span>
          <select
            className="input"
            value={(spec?.preset as string | undefined) ?? ""}
            onChange={(e) => apply(kind, { preset: e.target.value || null })}
          >
            <option value="">None</option>
            {PRESETS[kind].map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {spec && kind !== "scroll"
          ? tokenSelect(kind, "duration", "Duration", spec.duration)
          : null}
        {spec && (kind === "entrance" || kind === "hover")
          ? tokenSelect(kind, "easing", "Easing", spec.easing)
          : null}
        {spec && kind === "entrance" ? (
          <>
            {number(kind, "delay", "Delay (ms)", motion.entrance?.delay, 5000)}
            {node.children.length > 1
              ? number(kind, "stagger", "Stagger (ms)", motion.entrance?.stagger, 1000)
              : null}
          </>
        ) : null}
        {spec && kind === "scroll" ? (
          <label className="motion-field motion-wide">
            <span>Strength</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.1}
              value={motion.scroll?.intensity ?? 0.5}
              onChange={(e) => apply(kind, { intensity: Number(e.target.value) }, "intensity")}
            />
          </label>
        ) : null}
      </div>
    );
  };

  return (
    <section className="panel-section motion" aria-label="Motion">
      <h2 className="panel-title">Motion</h2>
      {(Object.keys(PRESETS) as (keyof MotionSpec)[]).map(effect)}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <label className="motion-field motion-wide">
        <span>Motion in the whole project</span>
        <select
          className="input"
          value={intensity}
          onChange={(e) => {
            const r = store
              .getState()
              .dispatch(
                [{ type: "dna.update", params: { motion: { intensity: e.target.value } } }],
                { label: "Motion intensity" },
              );
            setError(r.ok ? null : r.error.message);
          }}
        >
          <option value="none">Off</option>
          <option value="subtle">Subtle</option>
          <option value="expressive">Expressive</option>
        </select>
      </label>
      <Button onPress={preview} isDisabled={intensity === "none" || !canPreview(doc, node.id)}>
        <Play size={14} aria-hidden /> {playing ? "Playing…" : "Preview motion"}
      </Button>
      {intensity === "none" ? (
        <p className="hint">Motion is off for this project.</p>
      ) : !canPreview(doc, node.id) ? (
        <p className="hint">
          Preview plays “When it appears” and “Reveal while scrolling”. Hover effects work directly
          on the canvas.
        </p>
      ) : null}
      {reduced ? (
        <p className="hint" role="note">
          Your system asks for reduced motion, so motion and previews stay still on this device.
          Visitors without that setting will see it.
        </p>
      ) : null}
    </section>
  );
}
