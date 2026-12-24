/** One place to find material: what is built in, and on request what open sources hold. */
import { lazy, Suspense, useDeferredValue, useState } from "react";
import { Sheet } from "../create/CreatePanel.tsx";
import { useEditorStore } from "../editor/store-context.tsx";
import { Button } from "../ui/primitives.tsx";
import { STOCK_KINDS, type StockKind } from "./kinds.ts";
import { creditsText } from "./online/credits.ts";
import { hasOnline } from "./online/sources.ts";
import { SHELVES } from "./shelves.tsx";
import "./stock.css";

const OnlineResults = lazy(() => import("./online/OnlineResults.tsx"));

export default function FindPanel({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const [kind, setKind] = useState<StockKind>("pictures");
  const [typed, setTyped] = useState("");
  // Words go to the sources only once they are submitted, and only for the kind on screen then.
  const [sent, setSent] = useState<{ kind: StockKind; query: string } | null>(null);
  const [message, setMessage] = useState("");
  const filter = useDeferredValue(typed);
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const Shelf = SHELVES[kind];

  const copyCredits = async () => {
    const text = creditsText(store.getState().doc);
    if (!text) return setMessage("Nothing in this project needs a credit.");
    await navigator.clipboard.writeText(text);
    setMessage("Credits copied");
  };

  return (
    <Sheet title="Find" onClose={onClose}>
      <div className="stock">
        <nav className="stock-kinds" aria-label="Kinds">
          {STOCK_KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              aria-current={k.id === kind ? "page" : undefined}
              onClick={() => {
                setKind(k.id);
                setMessage("");
                setSent(null);
              }}
            >
              {k.label}
            </button>
          ))}
          <Button onPress={() => void copyCredits()}>Copy credits</Button>
        </nav>
        <div className="stock-main">
          <form
            className="stock-search"
            onSubmit={(e) => {
              e.preventDefault();
              if (hasOnline(kind) && typed.trim()) setSent({ kind, query: typed.trim() });
            }}
          >
            <input
              type="search"
              aria-label="Search words"
              placeholder="Search"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              // biome-ignore lint/a11y/noAutofocus: the panel is opened in order to search
              autoFocus
            />
            {hasOnline(kind) ? (
              <button type="submit" className="btn" disabled={!typed.trim()}>
                Search online
              </button>
            ) : null}
          </form>
          <p className="stock-note" role="status">
            {message}
          </p>
          <div className="stock-scroll">
            {Shelf ? (
              <section aria-label="Built in">
                <Shelf key={kind} words={words} say={setMessage} onClose={onClose} />
              </section>
            ) : null}
            {sent && sent.kind === kind ? (
              <Suspense fallback={<p className="hint">Loading…</p>}>
                <section aria-label="Online">
                  <OnlineResults kind={sent.kind} query={sent.query} />
                </section>
              </Suspense>
            ) : !Shelf ? (
              <p className="hint">Search for a font by name</p>
            ) : null}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
