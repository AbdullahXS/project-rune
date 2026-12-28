/** The fonts of the design this device lacks, each with open substitutes. */
import { useEffect, useRef, useState } from "react";
import { useEditor, useEditorStore } from "../../editor/store-context.tsx";
import { Button } from "../../ui/primitives.tsx";
import { type Missing, missingFonts, type Substitute, substitute, substitutes } from "./missing.ts";
import "./font.css";

const reason = (s: Substitute) =>
  s.moved === 0 ? "Same lines" : s.moved === 1 ? "1 line moves" : `${s.moved} lines move`;

function One({ missing, say }: { missing: Missing; say: (message: string) => void }) {
  const store = useEditorStore();
  const [found, setFound] = useState<Substitute[] | "working" | null>(null);
  const stop = useRef(new AbortController());
  useEffect(() => {
    stop.current = new AbortController();
    return () => stop.current.abort();
  }, []);
  const look = async () => {
    setFound("working");
    try {
      setFound(await substitutes(store.getState().doc, missing, stop.current.signal));
    } catch {
      if (stop.current.signal.aborted) return;
      setFound(null);
      say("Substitutes could not be measured.");
    }
  };
  // Without the widths of the missing font there is nothing honest to order by.
  const known = missing.widths !== undefined || missing.twin !== undefined;
  return (
    <section aria-label={`Missing ${missing.family}`}>
      <h3 className="font-missing">
        <span>Missing: {missing.family}</span>
        {known && found === null ? <Button onPress={() => void look()}>Substitutes</Button> : null}
      </h3>
      {found === "working" ? <p className="hint">Measuring…</p> : null}
      {Array.isArray(found) ? (
        <ul className="stock-list">
          {found.slice(0, 8).map((s) => (
            <li key={s.family.family}>
              <span>{s.family.family}</span>
              <span className="stock-note">{reason(s)}</span>
              <Button
                aria-label={`Use ${s.family.family}`}
                onPress={() => {
                  if (substitute(store, missing, s.family)) {
                    say(`${missing.family} is now ${s.family.family}`);
                  }
                }}
              >
                Use
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export default function MissingFonts({ say }: { say: (message: string) => void }) {
  const dna = useEditor((s) => s.doc.dna);
  const assets = useEditor((s) => s.doc.assets);
  const store = useEditorStore();
  const [missing, setMissing] = useState<Missing[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: fonts and their files decide the list
  useEffect(() => {
    let live = true;
    void missingFonts(store.getState().doc).then((found) => live && setMissing(found));
    return () => {
      live = false;
    };
  }, [dna, assets, store]);
  return missing.map((m) => <One key={m.family} missing={m} say={say} />);
}
