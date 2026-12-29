/** A field to write to colleagues in: `@` offers their names, Ctrl+Enter sends. */
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../ui/primitives.tsx";
import { complete, type Named, namedIn, suggest, typedName } from "./mentions.ts";

export function WriteField({
  label,
  submit,
  people,
  start = "",
  focus,
  onSend,
  onCancel,
}: {
  label: string;
  submit: string;
  /** Whoever can be named. */
  people: readonly Named[];
  start?: string;
  /** A new value puts the caret into the field. */
  focus?: number | undefined;
  /** Resolves to what went wrong; what was typed then stays. */
  onSend: (body: string, mentions: string[]) => Promise<string | null>;
  onCancel?: (() => void) | undefined;
}) {
  const [body, setBody] = useState(start);
  const [caret, setCaret] = useState(start.length);
  const [picked, setPicked] = useState(0);
  const [shut, setShut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const next = useRef<number | null>(null);
  const list = useId();
  const found = shut ? [] : suggest(typedName(body, caret), people);
  const at = Math.min(picked, found.length - 1);

  useLayoutEffect(() => {
    if (focus) field.current?.focus();
  }, [focus]);
  // After a name was put in, the caret stands behind it.
  useLayoutEffect(() => {
    if (next.current === null) return;
    field.current?.setSelectionRange(next.current, next.current);
    next.current = null;
  });

  const put = (person: Named) => {
    const done = complete(body, caret, person.name);
    next.current = done.at;
    setBody(done.body);
    setCaret(done.at);
    setPicked(0);
    field.current?.focus();
  };
  const send = async () => {
    const text = body.trim();
    if (busy || !text) return;
    setBusy(true);
    const wrong = await onSend(text, namedIn(text, people));
    setBusy(false);
    setProblem(wrong);
    if (!wrong) {
      setBody("");
      setCaret(0);
    }
  };

  return (
    <form
      className="cm-write"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <textarea
        ref={field}
        className="input textarea"
        aria-label={label}
        placeholder={`${label}, @ for a colleague`}
        rows={2}
        maxLength={5000}
        value={body}
        role="combobox"
        aria-expanded={found.length > 0}
        aria-controls={list}
        aria-autocomplete="list"
        aria-activedescendant={found.length ? `${list}-${at}` : undefined}
        onChange={(e) => {
          setBody(e.target.value);
          setCaret(e.target.selectionStart);
          setPicked(0);
          setShut(false);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          const person = found[at];
          if (person) {
            if (e.key === "Enter" || e.key === "Tab") put(person);
            else if (e.key === "ArrowDown") setPicked((at + 1) % found.length);
            else if (e.key === "ArrowUp") setPicked((at + found.length - 1) % found.length);
            else if (e.key === "Escape") setShut(true);
            else return;
            e.preventDefault();
          } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void send();
          } else if (e.key === "Escape" && onCancel) {
            e.preventDefault();
            onCancel();
          }
        }}
      />
      <div id={list} role="listbox" aria-label="Colleagues" className="cm-names">
        {found.map((p, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the field above has the keys
          <div
            key={p.user_id}
            id={`${list}-${i}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === at}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => put(p)}
          >
            {p.name}
          </div>
        ))}
      </div>
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      {body.trim() || onCancel ? (
        <div className="cm-actions">
          {onCancel ? (
            <Button variant="ghost" onPress={onCancel}>
              Cancel
            </Button>
          ) : null}
          <Button type="submit" variant="primary" isDisabled={busy || !body.trim()}>
            {submit}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
