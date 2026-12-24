/** The pieces every step of Guided is made of. */
import type { Operation, StyleKey, StyleProps } from "@rune/document";
import { type ReactNode, useState } from "react";
import { useStillness } from "../../../ui/appearance.ts";
import { useEditorStore } from "../../store-context.tsx";
import { ElementPreview } from "../ElementPreview.tsx";
import type { Answer } from "../guided-model.ts";
import { sameValues } from "../states/state-model.ts";
import { useStyleCtx } from "../style-context.tsx";
import { RadioGrid } from "./RadioGrid.tsx";

const NOTHING: StyleProps = {};

export function Ask({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="gd-ask" aria-label={title}>
      <h4>{title}</h4>
      {children}
    </section>
  );
}

const opened = new Set<string>();

/** The exact way, for those who know the number. Stays open from one element to the next. */
export function Custom({ step, children }: { step: string; children: ReactNode }) {
  const [open, setOpen] = useState(opened.has(step));
  return (
    <details
      className="gd-more"
      open={open}
      onToggle={(e) => {
        const now = e.currentTarget.open;
        setOpen(now);
        if (now) opened.add(step);
        else opened.delete(step);
      }}
    >
      <summary>Custom</summary>
      {open ? <div className="gd-custom">{children}</div> : null}
    </details>
  );
}

/** One choice shown on the element itself; `play` moves it while it is pointed at. */
export function PictureChoice({
  label,
  isOn,
  look = NOTHING,
  play,
  height = 60,
  onPick,
}: {
  label: string;
  isOn: boolean;
  look?: StyleProps;
  play?: string;
  height?: number;
  onPick: () => void;
}) {
  const { node } = useStyleCtx();
  const still = useStillness();
  const [near, setNear] = useState(false);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a picture of the element in a single choice
    <button
      type="button"
      role="radio"
      className="st-cell"
      aria-checked={isOn}
      onClick={onPick}
      onPointerEnter={() => setNear(true)}
      onPointerLeave={() => setNear(false)}
      onFocus={() => setNear(true)}
      onBlur={() => setNear(false)}
    >
      <ElementPreview
        nodeId={node.id}
        look={look}
        height={height}
        {...(play && near && !still && { play })}
      />
      <span>{label}</span>
    </button>
  );
}

/** Whether the element wears a look: every property the set decides is as the look says. */
export function useWorn(answers: readonly Answer[], keys: readonly StyleKey[]) {
  const ctx = useStyleCtx();
  if (keys.some((k) => ctx.mixed(k))) return null;
  const plain = (v: unknown) => (v === 0 || v === "none" || v === "transparent" ? undefined : v);
  return (
    answers.find((a) =>
      keys.every((k) => sameValues(plain(ctx.resolve(k).value), plain(a.look[k]))),
    )?.id ?? null
  );
}

/** What to take back so that only `look` is left of `keys`. */
export function useSwap() {
  const ctx = useStyleCtx();
  return (look: StyleProps, keys: readonly StyleKey[], label: string, group: string) => {
    const unset = keys.filter((k) => !(k in look) && ctx.resolve(k).state === "set");
    return ctx.apply({ set: look, ...(unset.length > 0 && { unset }) }, label, group);
  };
}

export function Looks({
  label,
  answers,
  keys,
  group,
  onPick,
}: {
  label: string;
  answers: readonly Answer[];
  keys: readonly StyleKey[];
  group: string;
  onPick?: (answer: Answer) => void;
}) {
  const worn = useWorn(answers, keys);
  const swap = useSwap();
  if (answers.length === 0) return null;
  return (
    <RadioGrid label={label}>
      {answers.map((a) => (
        <PictureChoice
          key={a.id}
          label={a.label}
          look={a.look}
          isOn={a.id === worn}
          onPick={() => (onPick ? onPick(a) : swap(a.look, keys, label, group))}
        />
      ))}
    </RadioGrid>
  );
}

/** Words to choose between, for what a picture would not show better. */
export function Chips<T extends string>({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: T | null;
  options: readonly (readonly [T, string])[];
  onPick: (value: T) => void;
}) {
  return (
    <RadioGrid label={label} className="gd-chips">
      {options.map(([id, text]) => (
        // biome-ignore lint/a11y/useSemanticElements: a chip in a single choice
        <button
          key={id}
          type="button"
          role="radio"
          className="gd-chip"
          aria-checked={id === value}
          onClick={() => onPick(id)}
        >
          {text}
        </button>
      ))}
    </RadioGrid>
  );
}

/** Several operations as one undo step; says why not when they are refused. */
export function useSend() {
  const store = useEditorStore();
  return (ops: Operation[], label: string, coalesceKey?: string): string | null => {
    if (ops.length === 0) return null;
    const r = store.getState().dispatch(ops, { label, ...(coalesceKey && { coalesceKey }) });
    return r.ok ? null : r.error.message;
  };
}
