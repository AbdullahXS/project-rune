/** One place to find material: what is built in, and on request what open sources hold. */
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useState } from "react";
import { offersServer } from "../api/server.ts";
import { Sheet } from "../create/CreatePanel.tsx";
import { useEditor } from "../editor/store-context.tsx";
import { useSession } from "../sync/hooks.ts";
import { workspaceOf } from "../workspaces/registry.ts";
import { stockKindsFor } from "../workspaces/setup.ts";
import type { StockKind } from "./kinds.ts";
import { readPassedOn } from "./online/relay.ts";
import { afterSignIn, hasOnline } from "./online/sources.ts";
import { itemsFor, readLibrary, useLibrary } from "./packs/library.ts";
import { SHELVES } from "./shelves.tsx";
import "./stock.css";

const PackItems = lazy(() => import("./packs/PackItems.tsx"));
const PacksView = lazy(() => import("./packs/PacksView.tsx"));
const OnlineResults = lazy(() => import("./online/OnlineResults.tsx"));
const MissingFonts = lazy(() => import("./font/MissingFonts.tsx"));
const LinkView = lazy(() => import("./link/LinkView.tsx"));
const CreditsView = lazy(() => import("./link/CreditsView.tsx"));

export default function FindPanel({ onClose }: { onClose: () => void }) {
  const kinds = stockKindsFor(useEditor((s) => workspaceOf(s.doc).id));
  const [kind, setKind] = useState<StockKind>(() => kinds.first[0]!.id);
  // A view of its own in place of a kind.
  const [view, setView] = useState<"packs" | "link" | "credits" | null>(null);
  const { offered, installed } = useLibrary();
  useEffect(() => void readLibrary(), []);
  const { status } = useSession();
  // Drawn again once it is known which sources the server passes on.
  const [, setAsked] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked anew after signing in or out
  useEffect(() => {
    let gone = false;
    void readPassedOn().then(() => {
      if (!gone) setAsked((n) => n + 1);
    });
    return () => {
      gone = true;
    };
  }, [status]);
  const [typed, setTyped] = useState("");
  // Words go to the sources only once they are submitted, and only for the kind on screen then.
  const [sent, setSent] = useState<{ kind: StockKind; query: string } | null>(null);
  const [message, setMessage] = useState("");
  const [trying, setTrying] = useState(false);
  const filter = useDeferredValue(typed);
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const Shelf = SHELVES[kind];
  const more = status === "signedOut" && offersServer() ? afterSignIn(kind).map((s) => s.name) : [];
  const fromPacks = useMemo(() => itemsFor(kind, installed), [kind, installed]);

  return (
    <Sheet title="Find" onClose={onClose}>
      <div className="stock" data-trying={trying || undefined}>
        <nav className="stock-kinds" aria-label="Kinds">
          {[...kinds.first, ...kinds.more].map((k) => (
            <button
              key={k.id}
              type="button"
              aria-current={k.id === kind && !view ? "page" : undefined}
              data-rest={k === kinds.more[0] ? "" : undefined}
              onClick={() => {
                setKind(k.id);
                setView(null);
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
              aria-current={view === "packs" ? "page" : undefined}
              onClick={() => setView("packs")}
            >
              Packs
            </button>
          ) : null}
          <button
            type="button"
            aria-current={view === "link" ? "page" : undefined}
            onClick={() => {
              setView("link");
              setMessage("");
            }}
          >
            From link
          </button>
          <button
            type="button"
            aria-current={view === "credits" ? "page" : undefined}
            onClick={() => {
              setView("credits");
              setMessage("");
            }}
          >
            Credits
          </button>
        </nav>
        {view ? (
          <div className="stock-main">
            <p className="stock-note" role="status">
              {message}
            </p>
            <Suspense fallback={<p className="hint">Loading…</p>}>
              {view === "packs" ? <PacksView /> : null}
              {view === "link" ? <LinkView say={setMessage} /> : null}
              {view === "credits" ? <CreditsView say={setMessage} onClose={onClose} /> : null}
            </Suspense>
          </div>
        ) : null}
        <div className="stock-main" hidden={view !== null}>
          <form
            className="stock-search"
            onSubmit={(e) => {
              e.preventDefault();
              if (hasOnline(kind) && typed.trim()) setSent({ kind, query: typed.trim() });
            }}
          >
            <input
              type="search"
              className="input"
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
            {kind === "fonts" ? (
              <Suspense fallback={null}>
                <MissingFonts say={setMessage} />
              </Suspense>
            ) : null}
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
                  <OnlineResults
                    key={sent.kind}
                    kind={sent.kind}
                    query={sent.query}
                    onTrying={setTrying}
                    onPlacedInFrame={onClose}
                  />
                </section>
              </Suspense>
            ) : !Shelf && fromPacks.length === 0 ? (
              <p className="hint">
                {kind === "films" ? "Search for footage" : "Search for a font by name"}
              </p>
            ) : null}
            {more.length > 0 ? (
              <p className="hint">Sign in to search {new Intl.ListFormat("en").format(more)} too</p>
            ) : null}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
