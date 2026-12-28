/** One place to find material: what is built in, and on request what open sources hold. */
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useState } from "react";
import { Sheet } from "../create/CreatePanel.tsx";
import { useEditorStore } from "../editor/store-context.tsx";
import { Button } from "../ui/primitives.tsx";
import { STOCK_KINDS, type StockKind } from "./kinds.ts";
import { creditsText } from "./online/credits.ts";
import { hasOnline } from "./online/sources.ts";
import { itemsFor, readLibrary, useLibrary } from "./packs/library.ts";
import { SHELVES } from "./shelves.tsx";
import "./stock.css";

const PackItems = lazy(() => import("./packs/PackItems.tsx"));
const PacksView = lazy(() => import("./packs/PacksView.tsx"));
const OnlineResults = lazy(() => import("./online/OnlineResults.tsx"));

export default function FindPanel({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const [kind, setKind] = useState<StockKind>("pictures");
  const [packs, setPacks] = useState(false);
  const { offered, installed } = useLibrary();
  useEffect(() => void readLibrary(), []);
  const [typed, setTyped] = useState("");
  // Words go to the sources only once they are submitted, and only for the kind on screen then.
  const [sent, setSent] = useState<{ kind: StockKind; query: string } | null>(null);
  const [message, setMessage] = useState("");
  const filter = useDeferredValue(typed);
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const Shelf = SHELVES[kind];
  const fromPacks = useMemo(() => itemsFor(kind, installed), [kind, installed]);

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
              aria-current={k.id === kind && !packs ? "page" : undefined}
              onClick={() => {
                setKind(k.id);
                setPacks(false);
                setMessage("");
                setSent(null);
              }}
            >
              {k.label}
            </button>
          ))}
          {offered.length > 0 || installed.length > 0 ? (
            <button
              type="button"
              className="stock-packs"
              aria-current={packs ? "page" : undefined}
              onClick={() => setPacks(true)}
            >
              Packs
            </button>
          ) : null}
          <Button onPress={() => void copyCredits()}>Copy credits</Button>
        </nav>
        {packs ? (
          <Suspense fallback={<p className="hint">Loading…</p>}>
            <PacksView />
          </Suspense>
        ) : null}
        <div className="stock-main" hidden={packs}>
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
            {fromPacks.length > 0 ? (
              <Suspense fallback={<p className="hint">Loading…</p>}>
                <section aria-label="From packs">
                  <PackItems
                    key={kind}
                    items={fromPacks}
                    words={words}
                    say={setMessage}
                    onClose={onClose}
                  />
                </section>
              </Suspense>
            ) : null}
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
            ) : !Shelf && fromPacks.length === 0 ? (
              <p className="hint">Search for a font by name</p>
            ) : null}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
