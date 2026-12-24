import type { Vec2, Vec3 } from "@rune/document";
import { keyAt, resolveColor, snapToFrame } from "@rune/motion";
import { ChevronLeft, ChevronRight, Diamond, Link2, Spline, Timer, Unlink2 } from "lucide-react";
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  DialogTrigger,
  Popover,
  Button as RacButton,
  Dialog as RacDialog,
} from "react-aria-components";
import { DraftInput, scrubFrom } from "../editor/inspector/DraftInput.tsx";
import { ColorPicker } from "../editor/inspector/fields.tsx";
import { StyleContext, type StyleCtx } from "../editor/inspector/style-context.tsx";
import { type NumberRules, parseNumber, stepNumber } from "../editor/inspector/units.ts";
import { givesUp } from "./gesture.ts";
import "../editor/inspector/inspector.css";
import { seek } from "./actions.ts";
import { useSession, useShownDoc, useStillTime } from "./context.tsx";
import { toggleAnimation, toggleKey, writeValue } from "./edits.ts";
import { round } from "./geometry.ts";
import { isKeyed, type Prop, propAt, propName, valueAt } from "./properties.ts";
import type { Drag, Session } from "./session.ts";

/** Fields that write one value. A scrub or a colour session is one undo step. */

type Ops = Parameters<Session["run"]>[0];

export function useEdit(label: string) {
  const session = useSession();
  const open = useRef<Drag | null>(null);
  const end = useRef<(commit: boolean) => void>(() => {});
  useEffect(() => () => end.current(true), []);
  const begin = () => {
    if (open.current) return;
    open.current = session.begin(label);
    end.current = (commit) => {
      if (commit) open.current?.commit();
      else open.current?.cancel();
      open.current = null;
    };
  };
  /** Press on a number field: until release, changes are only shown. */
  const press = () => {
    begin();
    const up = () => {
      off();
      end.current(true);
    };
    const key = (e: KeyboardEvent) => {
      if (!givesUp(e)) return;
      e.preventDefault();
      e.stopPropagation();
      open.current?.cancel();
    };
    const off = () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", key, true);
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("keydown", key, true);
  };
  const apply = (ops: Ops, coalesce: string) => {
    if (open.current) open.current.update(ops);
    else session.run(ops, label, coalesce);
  };
  return { begin, press, finish: () => end.current(true), apply };
}

const presses = new WeakMap<Element, () => void>();

/** Drags the first number of a row by the row's name. */
export function scrubRow(e: ReactPointerEvent<HTMLElement>): void {
  const num = e.currentTarget.parentElement?.querySelector(".ci-value .num");
  const press = num && presses.get(num);
  if (!press || e.button !== 0) return;
  press();
  scrubFrom(e, num.querySelector("input"));
}

export function NumberField({
  label,
  value,
  min = -1e6,
  max = 1e6,
  scale = 1,
  step = 1,
  unit,
  onValue,
  disabled,
}: {
  label: string;
  value: number;
  /** Limits and step are in stored units for `min`/`max`, shown units for `step`. */
  min?: number;
  max?: number;
  scale?: number;
  step?: number;
  unit?: string | undefined;
  onValue: (stored: number, edit: ReturnType<typeof useEdit>) => void;
  disabled?: boolean;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const edit = useEdit(label);
  const [error, setError] = useState<string | null>(null);
  const rules: NumberRules = { min: min * scale, max: max * scale };
  const show = (n: number) => String(round(n * scale, 2));
  const stored = (n: number) => round(n / scale, 6);
  // The name of the row is dragged; the press there makes the whole drag one undo step.
  const press = useRef(edit.press);
  press.current = edit.press;
  useEffect(() => {
    const el = box.current;
    if (!el || disabled) return;
    presses.set(el, () => press.current());
    return () => void presses.delete(el);
  }, [disabled]);
  return (
    <span ref={box} className="num" title={error ?? undefined}>
      <DraftInput<number>
        label={label}
        value={value}
        inputMode="decimal"
        readOnly={Boolean(disabled)}
        toText={show}
        parse={(t) => {
          const p = parseNumber(t, rules);
          return p.ok ? { ok: true, value: stored(p.value) } : p;
        }}
        step={(t, d, shift) => {
          const p = stepNumber(t, d, shift, step, rules);
          return p.ok ? { ok: true, value: stored(p.value) } : p;
        }}
        onCommit={(v) => v !== undefined && onValue(v, edit)}
        onError={setError}
        className={error ? "num-bad" : ""}
      />
      {unit ? <span className="num-unit">{unit}</span> : null}
    </span>
  );
}

/** A colour: the swatch opens the Studio's colour picker; the visit is one undo step. */
export function ColorField({
  label,
  value,
  onValue,
}: {
  label: string;
  value: string | { token: string };
  onValue: (v: string | { token: string }, edit: ReturnType<typeof useEdit>) => void;
}) {
  const doc = useShownDoc();
  const edit = useEdit(label);
  const [error, setError] = useState<string | null>(null);
  const [r, g, b, a] = resolveColor(doc, value);
  const css = `rgb(${r * 255} ${g * 255} ${b * 255} / ${a})`;
  const name = typeof value === "string" ? value : value.token.slice("color.".length);
  return (
    <DialogTrigger onOpenChange={(open) => (open ? edit.begin() : edit.finish())}>
      <RacButton className="comp-swatch" aria-label={`${label} ${name}`}>
        <span style={{ background: css }} />
      </RacButton>
      <Popover className="comp-popover" placement="bottom end" offset={4}>
        <RacDialog aria-label={label} className="comp-popover-body">
          <StyleContext value={{ dna: doc.dna } as StyleCtx}>
            <ColorPicker
              label={label}
              value={value}
              onPick={(v) => onValue(v, edit)}
              onError={setError}
            />
          </StyleContext>
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
        </RacDialog>
      </Popover>
    </DialogTrigger>
  );
}

/** Properties whose numbers were unlinked by hand. */
const unlinked = new Set<string>();

function LinkScale({
  id,
  on,
  onChange,
}: {
  id: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <RacButton
      className="btn btn-icon comp-mini"
      aria-label="Link scale"
      aria-pressed={on}
      onPress={() => {
        if (on) unlinked.add(id);
        else unlinked.delete(id);
        onChange(!on);
      }}
    >
      {on ? <Link2 size={12} aria-hidden /> : <Unlink2 size={12} aria-hidden />}
    </RacButton>
  );
}

/** The editable value of one property of one layer, as it is at the playhead. */
export function PropValue({ layerId, prop }: { layerId: string; prop: Prop }) {
  const session = useSession();
  const doc = useShownDoc();
  const time = useStillTime();
  const compId = session.view.getState().compositionId;
  const ref = { layerId, path: prop.path };
  const layer = doc.compositions?.[compId]?.layers[layerId];
  const locked = Boolean(layer?.locked);
  const [link, setLink] = useState(!unlinked.has(`${layerId} ${prop.path}`));
  const value = valueAt(doc, prop, time);
  const name = propName(prop);
  const write = (v: unknown, edit: ReturnType<typeof useEdit>) =>
    edit.apply(
      writeValue(session.comp(), ref, session.view.getState().time, v),
      `${layerId}:${prop.path}`,
    );
  const range = {
    ...(prop.min !== undefined && { min: prop.min }),
    ...(prop.max !== undefined && { max: prop.max }),
    ...(prop.scale !== undefined && { scale: prop.scale }),
    ...(prop.step !== undefined && { step: prop.step }),
    disabled: locked || Boolean(prop.locked),
  };
  if (prop.kind === "number") {
    return (
      <NumberField
        label={name}
        value={value as number}
        unit={prop.unit}
        onValue={write}
        {...range}
      />
    );
  }
  if (prop.kind === "color") {
    return <ColorField label={name} value={value as string} onValue={write} />;
  }
  if (prop.kind === "path") {
    const editing = session.view.getState().pathEdit;
    const on = editing?.layerId === layerId && editing.path === prop.path;
    return (
      <RacButton
        className="btn btn-ghost comp-mini"
        aria-label={`Edit ${name} on stage`}
        aria-pressed={on}
        isDisabled={locked}
        onPress={() => {
          const view = session.view.getState();
          view.selectLayers([layerId]);
          view.set({ pathEdit: on ? null : ref, point: null });
        }}
      >
        <Spline size={14} aria-hidden />
      </RacButton>
    );
  }
  if (prop.kind === "vec3" || prop.kind === "position3") {
    const all = value as Vec3;
    const even = /(^|[./])scale$/.test(prop.path);
    return (
      <span className="num-pair">
        {all.map((v, i) => {
          const axis = prop.axes?.[i] ?? "XYZ"[i];
          return (
            <NumberField
              key={axis}
              label={`${name} ${axis}`}
              value={v}
              unit={i === 2 ? prop.unit : undefined}
              onValue={(next, edit) => {
                // Linked scale keeps the proportions it has.
                const linkedUp = even && link && Math.abs(v) > 1e-9;
                const k = next / v;
                write(linkedUp ? all.map((n) => round(n * k, 6)) : all.with(i, next), edit);
              }}
              {...range}
            />
          );
        })}
        {even ? <LinkScale id={`${layerId} ${prop.path}`} on={link} onChange={setLink} /> : null}
      </span>
    );
  }
  const [x, y] = value as Vec2;
  const axes = prop.axes ?? ["X", "Y"];
  const uniform = prop.path.endsWith(".scale");
  const set = (i: 0 | 1) => (v: number, edit: ReturnType<typeof useEdit>) => {
    const next: Vec2 = i === 0 ? [v, y] : [x, v];
    // Linked scale keeps the proportion it has.
    if (uniform && link) {
      const own = i === 0 ? x : y;
      const other = i === 0 ? y : x;
      next[1 - i] = Math.abs(own) > 1e-9 ? round((other * v) / own, 6) : v;
    }
    write(next, edit);
  };
  return (
    <span className="num-pair">
      <NumberField
        label={`${name} ${axes[0]}`}
        value={x}
        unit={prop.unit}
        onValue={set(0)}
        {...range}
      />
      <NumberField
        label={`${name} ${axes[1]}`}
        value={y}
        unit={prop.unit}
        onValue={set(1)}
        {...range}
      />
      {uniform ? <LinkScale id={`${layerId} ${prop.path}`} on={link} onChange={setLink} /> : null}
    </span>
  );
}

/** Animate on/off: the stopwatch. */
export function Stopwatch({ layerId, prop }: { layerId: string; prop: Prop }) {
  const session = useSession();
  const on = isKeyed(prop);
  const name = propName(prop);
  return (
    <button
      type="button"
      className="stopwatch"
      aria-label={`Animate ${name}`}
      aria-pressed={on}
      onClick={() => {
        const view = session.view.getState();
        const doc = session.editor.getState().doc;
        const comp = session.comp();
        const layer = comp.layers[layerId];
        const current = layer && propAt(layer, prop.path);
        if (!current || layer.locked) return;
        session.run(
          toggleAnimation(
            comp,
            { layerId, path: prop.path },
            view.time,
            valueAt(doc, current, view.time),
          ),
          on ? "Remove animation" : "Animate",
        );
        view.set({ keys: [] });
      }}
    >
      <Timer size={13} aria-hidden />
    </button>
  );
}

/** Previous key, key here, next key. */
export function KeyNav({
  layerId,
  prop,
  children,
}: {
  layerId: string;
  prop: Prop;
  children?: ReactNode;
}) {
  const session = useSession();
  const time = useStillTime();
  const comp = session.comp();
  const name = propName(prop);
  const at = snapToFrame(time, comp.fps);
  const keys = prop.anim?.keys ?? [];
  const here = prop.anim ? keyAt(prop.anim, at) : undefined;
  const before = [...keys].reverse().find((k) => k.t < at - 1e-4);
  const after = keys.find((k) => k.t > at + 1e-4);
  return (
    <span className="key-nav">
      <button
        type="button"
        aria-label={`Previous ${name} keyframe`}
        disabled={!before}
        onClick={() => before && seek(session, before.t)}
      >
        <ChevronLeft size={12} aria-hidden />
      </button>
      <button
        type="button"
        className="key-toggle"
        aria-label={`${name} keyframe`}
        aria-pressed={Boolean(here)}
        onClick={() => {
          const view = session.view.getState();
          const comp = session.comp();
          const layer = comp.layers[layerId];
          const current = layer && propAt(layer, prop.path);
          if (!current || layer.locked) return;
          const value = valueAt(session.editor.getState().doc, current, view.time);
          session.run(toggleKey(comp, { layerId, path: prop.path }, view.time, value), "Keyframe");
        }}
      >
        <Diamond size={10} aria-hidden />
      </button>
      <button
        type="button"
        aria-label={`Next ${name} keyframe`}
        disabled={!after}
        onClick={() => after && seek(session, after.t)}
      >
        <ChevronRight size={12} aria-hidden />
      </button>
      {children}
    </span>
  );
}
