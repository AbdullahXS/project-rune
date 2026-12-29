/** Find words on every page, in components, tables and films, and put others in their place. */
import { useMemo, useState } from "react";
import { Form } from "react-aria-components";
import { Button, Dialog, TextField } from "../../ui/primitives.tsx";
import { componentOf } from "../quality/model.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { findText, type Hit, replaceOps } from "./find-text.ts";
import "./replace.css";

/** Around the first place, so that it can be told from others. */
const AROUND = 32;
/** More are found and replaced, but nobody reads through them. */
const SHOWN = 200;

function Line({ hit }: { hit: Hit }) {
  const [from, to] = hit.at[0] as [number, number];
  const start = Math.max(0, from - AROUND);
  const end = Math.min(hit.text.length, to + AROUND);
  return (
    <span className="rp-text">
      {start > 0 ? "…" : ""}
      {hit.text.slice(start, from)}
      <mark>{hit.text.slice(from, to)}</mark>
      {hit.text.slice(to, end)}
      {end < hit.text.length ? "…" : ""}
    </span>
  );
}

function Tick({
  label,
  isOn,
  onChange,
}: {
  label: string;
  isOn: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="rp-tick">
      <input type="checkbox" checked={isOn} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function ReplacePanel({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const [words, setWords] = useState("");
  const [other, setOther] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWords, setWholeWords] = useState(false);
  const [without, setWithout] = useState<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState<{ text: string; problem?: boolean } | null>(null);
  const hits = useMemo(
    () => findText(doc, { words, matchCase, wholeWords }),
    [doc, words, matchCase, wholeWords],
  );
  const chosen = hits.filter((h) => !without.has(h.key));
  const count = (list: readonly Hit[]) => list.reduce((sum, h) => sum + h.at.length, 0);

  const nameOf = ({ place }: Hit): string => {
    const component = place.nodeId ? componentOf(doc, place.nodeId) : null;
    const name =
      (place.compositionId && doc.compositions?.[place.compositionId]?.name) ||
      (component && doc.components?.[component]?.name) ||
      (place.pageId && doc.pages[place.pageId]?.name) ||
      "";
    return place.lang ? `${name}, ${place.lang}` : name;
  };
  const go = ({ place }: Hit) => {
    const s = store.getState();
    if (place.compositionId) s.openComposition(place.compositionId);
    else {
      s.openComposition(null);
      const component = place.nodeId ? componentOf(doc, place.nodeId) : null;
      if (component) s.editComponent(component);
      else if (place.pageId) s.setActivePage(place.pageId);
      if (place.nodeId) store.getState().select(place.nodeId);
    }
    onClose();
  };
  const replace = () => {
    const done = count(chosen);
    const r = store
      .getState()
      .dispatch(replaceOps(doc, chosen, other), { label: `Replace “${words}”`, own: true });
    setSaid(
      r.ok
        ? { text: done === 1 ? "1 replaced" : `${done} replaced` }
        : { text: r.error.message, problem: true },
    );
  };
  const search = (next: () => void) => {
    next();
    setWithout(new Set());
    setSaid(null);
  };

  return (
    <Dialog title="Find and replace" isOpen onOpenChange={(open) => !open && onClose()} wide>
      <Form
        className="rp"
        onSubmit={(e) => {
          e.preventDefault();
          if (chosen.length > 0) replace();
        }}
      >
        <div className="rp-fields">
          <TextField
            label="Find"
            value={words}
            onChange={(v) => search(() => setWords(v))}
            autoFocus
          />
          <TextField label="Replace with" value={other} onChange={setOther} />
        </div>
        <div className="rp-ticks">
          <Tick
            label="Match case"
            isOn={matchCase}
            onChange={(on) => search(() => setMatchCase(on))}
          />
          <Tick
            label="Whole words"
            isOn={wholeWords}
            onChange={(on) => search(() => setWholeWords(on))}
          />
          <span className="rp-count" role="status">
            {said ? said.text : words ? `${count(hits)} found` : ""}
          </span>
        </div>
        {hits.length > 0 ? (
          <ul className="rp-list" aria-label="Found">
            {hits.slice(0, SHOWN).map((hit) => (
              <li key={hit.key}>
                <input
                  type="checkbox"
                  aria-label={`Replace in ${nameOf(hit)}: ${hit.text.slice(0, 60)}`}
                  checked={!without.has(hit.key)}
                  onChange={(e) => {
                    const next = new Set(without);
                    if (e.target.checked) next.delete(hit.key);
                    else next.add(hit.key);
                    setWithout(next);
                  }}
                />
                <button type="button" onClick={() => go(hit)}>
                  <Line hit={hit} />
                  <span className="rp-where">
                    {nameOf(hit)}
                    {hit.at.length > 1 ? ` · ${hit.at.length}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {hits.length > SHOWN ? (
          <p className="rp-count">and {hits.length - SHOWN} more texts</p>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={onClose}>Close</Button>
          <Button variant="primary" type="submit" isDisabled={chosen.length === 0}>
            {chosen.length === 0 ? "Replace" : `Replace ${count(chosen)}`}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
