import {
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { numberKeys } from "../../touch/media.ts";
import type { ParseResult } from "./units.ts";

export interface DraftInputProps<T> {
  /** Accessible name. */
  label: string;
  /** Value set at the current target (undefined when inherited or unset). */
  value: T | undefined;
  placeholder?: string;
  readOnly?: boolean;
  toText: (v: T) => string;
  parse: (text: string) => ParseResult<T>;
  /** Arrow-key step; return null to ignore the key. */
  step?: (text: string, dir: 1 | -1, shift: boolean) => ParseResult<T> | null;
  /** `undefined` means "clear" (unset). */
  onCommit: (v: T | undefined) => void;
  onError: (message: string | null) => void;
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
  inputMode?: "decimal" | "text";
}

const scrubs = new WeakMap<HTMLInputElement, (e: ReactPointerEvent) => void>();

/** Drags the number of the field beside a name. A click without a drag goes on to typing. */
export function scrubFrom(e: ReactPointerEvent, input: HTMLInputElement | null | undefined): void {
  if (input) scrubs.get(input)?.(e);
}

/** Text input with a local draft. Invalid text shows an error and is never dispatched. */
export function DraftInput<T>(props: DraftInputProps<T>) {
  const shown = props.value === undefined ? "" : props.toText(props.value);
  const [draft, setDraft] = useState(shown);
  const draftRef = useRef(draft);
  const latest = useRef(props);
  latest.current = props;

  // Follow external changes (undo, reset, selection) but never clobber an equivalent draft ("24px" vs "24").
  useEffect(() => {
    const d = draftRef.current;
    if (d !== "" && shown !== "") {
      const p = latest.current.parse(d);
      if (p.ok && latest.current.toText(p.value) === shown) return;
    }
    draftRef.current = shown;
    setDraft(shown);
  }, [shown]);

  const update = (text: string) => {
    draftRef.current = text;
    setDraft(text);
  };

  const onChange = (text: string) => {
    update(text);
    if (text.trim() === "") {
      props.onError(null);
      return;
    }
    const r = props.parse(text);
    if (r.ok) {
      props.onError(null);
      props.onCommit(r.value);
    } else {
      props.onError(r.error);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!props.step || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const r = props.step(draft, e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
    if (!r) return;
    if (r.ok) {
      update(props.toText(r.value));
      props.onError(null);
      props.onCommit(r.value);
    } else {
      props.onError(r.error);
    }
  };

  const own = useRef<HTMLInputElement | null>(null);
  const scrub = (e: ReactPointerEvent) => {
    const input = own.current;
    const { step, readOnly } = latest.current;
    if (!input || !step || readOnly || e.button !== 0) return;
    // Without this the browser may start dragging selected text and swallow the gesture.
    e.preventDefault();
    (input.ownerDocument.activeElement as HTMLElement | null)?.blur();
    const from = draftRef.current || latest.current.placeholder || "0";
    const startX = e.clientX;
    let ticks = 0;
    const move = (ev: PointerEvent) => {
      const next = Math.trunc((ev.clientX - startX) / 4);
      if (next === ticks) return;
      ticks = next;
      let text = from;
      let value: T | undefined;
      for (let i = 0; i < Math.abs(next); i++) {
        const r = latest.current.step!(text, next > 0 ? 1 : -1, ev.shiftKey);
        if (!r?.ok) break;
        value = r.value;
        text = latest.current.toText(value);
      }
      if (value === undefined) return;
      update(text);
      latest.current.onError(null);
      latest.current.onCommit(value);
    };
    const stop = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      // No drag means a click: go on to typing. A finger that scrolled the panel meant neither.
      if (ticks === 0 && ev.type === "pointerup") {
        input.focus();
        input.select();
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  const onBlur = () => {
    if (draft.trim() === "" && props.value !== undefined) props.onCommit(undefined);
    props.onError(null);
    update(shown);
  };

  const takesMinus = () => {
    const r = props.parse("-1");
    return r.ok && Number(r.value) < 0;
  };
  const { inputRef } = props;
  const hold = useCallback(
    (el: HTMLInputElement | null) => {
      own.current = el;
      if (el) scrubs.set(el, (e) => begin.current(e));
      if (typeof inputRef === "function") inputRef(el);
      else if (inputRef) inputRef.current = el;
    },
    [inputRef],
  );
  const begin = useRef(scrub);
  begin.current = scrub;
  return (
    <input
      ref={hold}
      className={`input si-input ${props.className ?? ""}`}
      aria-label={props.label}
      value={draft}
      placeholder={props.placeholder}
      readOnly={props.readOnly}
      inputMode={props.inputMode === "decimal" ? numberKeys(takesMinus) : "text"}
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    />
  );
}
