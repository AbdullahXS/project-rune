/** Titles, signs, changes and 3D things that go into the film that is open. */
import { createComposition } from "@rune/document";
import { LAYER_PARTS, SCENE_PARTS } from "@rune/patterns/parts";
import { useMemo, useState } from "react";
import { openSession } from "../../composition/open-session.ts";
import { Sheet } from "../../create/CreatePanel.tsx";
import { useEditor, useEditorStore } from "../../editor/store-context.tsx";
import { reportError } from "../../engine/errors.ts";
import { FilmThumb } from "../../features/projects/FilmThumb.tsx";
import { workspaceOf } from "../../workspaces/registry.ts";
import { createSearch } from "../search.ts";
import { isScenePart, type Part, partPreview, putPart } from "./place.ts";
import "./parts.css";

const ALL: readonly Part[] = [...LAYER_PARTS, ...SCENE_PARTS];
const search = createSearch(ALL, (p) => ({ name: p.name, more: `${p.group} ${p.words}` }));

export default function PartsPanel({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const dna = useEditor((s) => s.doc.dna);
  const work = useEditor((s) => workspaceOf(s.doc).id);
  const film = useEditor((s) => s.compositionId);
  const [words, setWords] = useState("");
  const [group, setGroup] = useState("");
  const [message, setMessage] = useState("");

  // What suits the project comes first, and nothing is hidden.
  const all = useMemo(() => {
    const first = (p: Part) => (p.suits as readonly string[]).includes(work);
    const needle = words.trim().toLowerCase();
    return needle ? search(needle) : [...ALL.filter(first), ...ALL.filter((p) => !first(p))];
  }, [work, words]);
  const groups = [...new Set(all.map((p) => p.group))];
  const shown = all.filter((p) => !group || p.group === group || words.trim());

  const add = (part: Part) => {
    const { doc, dispatch } = store.getState();
    // On a page the first film of the project is meant; a project without one gets it.
    const own = film ? doc.compositions?.[film] : Object.values(doc.compositions ?? {})[0];
    const comp = own ?? createComposition({ name: "Film", duration: 10 });
    const view = openSession()?.view;
    const now = view?.getState();
    try {
      const { ops, layers, objects } = putPart(doc, comp, part, {
        time: now?.time ?? 0,
        picked: now?.layers ?? [],
      });
      const begin = own
        ? []
        : [{ type: "composition.add", params: { composition: comp } } as const];
      const result = dispatch([...begin, ...ops], { label: `Add ${part.name}` });
      if (!result.ok) return setMessage(result.error.message);
      if (!film) store.getState().openComposition(comp.id);
      now?.selectLayers(layers);
      if (objects.length) view?.getState().set({ objects });
      onClose();
    } catch (error) {
      setMessage(reportError(error, "part of a film").message);
    }
  };

  return (
    <Sheet title="Parts" onClose={onClose}>
      <div className="film-parts">
        <div className="film-parts-head">
          <input
            type="search"
            className="input"
            aria-label="Search parts"
            placeholder="Search"
            value={words}
            onChange={(e) => setWords(e.target.value)}
          />
          <fieldset>
            <legend className="sr-only">Group</legend>
            {["", ...groups].map((g) => (
              <button
                key={g || "all"}
                type="button"
                aria-pressed={group === g}
                onClick={() => setGroup(g)}
              >
                {g || "All"}
              </button>
            ))}
          </fieldset>
        </div>
        {message ? (
          <p className="field-error" role="alert">
            {message}
          </p>
        ) : null}
        <ul>
          {shown.map((part) => (
            <li key={part.id}>
              <button type="button" onClick={() => add(part)}>
                <PartThumb dna={dna} part={part} />
                <span>{part.name}</span>
                <small>{isScenePart(part) ? "3D" : `${part.seconds} s`}</small>
              </button>
            </li>
          ))}
        </ul>
        {shown.length === 0 ? <p className="hint">Nothing by that name</p> : null}
      </div>
    </Sheet>
  );
}

function PartThumb({ dna, part }: { dna: Parameters<typeof partPreview>[0]; part: Part }) {
  const doc = useMemo(() => partPreview(dna, part), [dna, part]);
  return <FilmThumb doc={doc} />;
}
