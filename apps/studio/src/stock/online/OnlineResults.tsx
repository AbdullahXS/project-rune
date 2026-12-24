/**
 * Results from online sources for the last submitted search. Nothing is asked of any source until
 * `query` holds words the person has submitted.
 */
import { useEffect, useRef, useState } from "react";
import { useEditorStore } from "../../editor/store-context.tsx";
import { Button, Dialog } from "../../ui/primitives.tsx";
import type { StockKind } from "../kinds.ts";
import { warningFor } from "./licence.ts";
import { OnlineError } from "./net.ts";
import { type Answer, searchOnline } from "./search.ts";
import { type Source, sourcesFor } from "./sources.ts";
import { Thumb } from "./Thumb.tsx";
import { canPlace, take } from "./take.ts";
import type { Result } from "./types.ts";
import "./online.css";

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

interface Choice {
  result: Result;
  how: "place" | "keep";
}

export default function OnlineResults({ kind, query }: { kind: StockKind; query: string }) {
  const store = useEditorStore();
  const online = useOnline();
  const sources = sourcesFor(kind);
  const asked = query.trim();
  // Counts "Try again", so that the same words are searched anew.
  const [attempt, setAttempt] = useState(0);
  const key = `${kind}\n${asked}\n${attempt}`;
  const [found, setFound] = useState<{ key: string; answers: Map<string, Answer> }>({
    key: "",
    answers: new Map(),
  });
  const [working, setWorking] = useState<string | null>(null);
  const [asking, setAsking] = useState<Choice | null>(null);
  const [note, setNote] = useState("");
  const downloads = useRef<AbortController | null>(null);

  useEffect(() => {
    downloads.current = new AbortController();
    return () => downloads.current?.abort();
  }, []);

  useEffect(() => {
    if (!asked || !online) return;
    const stop = new AbortController();
    setNote("");
    setFound({ key, answers: new Map() });
    void searchOnline(kind, asked, stop.signal, (source, answer) =>
      setFound((now) => ({ key, answers: new Map(now.answers).set(source.id, answer) })),
    );
    return () => stop.abort();
  }, [kind, asked, key, online]);

  if (!asked || !sources.length) return null;
  if (!online) return <p className="hint online-note">Offline</p>;

  const answers = found.key === key ? found.answers : new Map<string, Answer>();

  const fetchIt = async ({ result, how }: Choice) => {
    setAsking(null);
    setWorking(`${result.source}:${result.id}`);
    setNote(`Downloading ${result.name}`);
    const signal = downloads.current?.signal;
    try {
      await take(store, result, how, { signal });
      setNote(how === "place" ? `Placed ${result.name}` : `${result.name} is in Assets`);
    } catch (error) {
      if (signal?.aborted) return;
      setNote(
        `${result.name}: ${error instanceof OnlineError ? error.message : "could not be added."}`,
      );
    }
    setWorking(null);
  };

  const choose = (choice: Choice) => {
    if (warningFor(choice.result.licence)) setAsking(choice);
    else void fetchIt(choice);
  };

  const item = (result: Result) => {
    const id = `${result.source}:${result.id}`;
    const by = [result.author, result.licence.name].filter(Boolean).join(" · ");
    const place = canPlace(result);
    return (
      <li key={id} className="online-item" title={[result.name, by, result.caution].join("\n")}>
        <Thumb result={result} />
        <span className="online-name">{result.name}</span>
        <span className="online-by">{by}</span>
        {result.caution ? <span className="online-by">{result.caution}</span> : null}
        <span className="online-actions">
          {place ? (
            <Button
              variant="ghost"
              aria-label={`Place ${result.name} on page`}
              isDisabled={working !== null}
              onPress={() => choose({ result, how: "place" })}
            >
              Place
            </Button>
          ) : null}
          <Button
            variant="ghost"
            aria-label={`Keep ${result.name} in Assets`}
            isDisabled={working !== null}
            onPress={() => choose({ result, how: "keep" })}
          >
            Keep
          </Button>
          <a
            href={result.page}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Source page of ${result.name}`}
          >
            Source
          </a>
        </span>
      </li>
    );
  };

  const section = (source: Source) => {
    const answer = answers.get(source.id) ?? { state: "waiting" };
    return (
      <section key={source.id} aria-label={source.name} aria-busy={answer.state === "waiting"}>
        <h3 className="online-source">
          {source.name}
          {source.id === "polyhaven" ? (
            <a href="https://polyhaven.com" target="_blank" rel="noopener noreferrer">
              Powered by Poly Haven
            </a>
          ) : null}
        </h3>
        {answer.state === "waiting" ? <p className="hint">Searching…</p> : null}
        {answer.state === "failed" ? (
          <p className="online-failed">
            {answer.message}
            <Button variant="ghost" onPress={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </p>
        ) : null}
        {answer.state === "done" ? (
          answer.results.length ? (
            <ul className="online-grid">{answer.results.map(item)}</ul>
          ) : (
            <p className="hint">Nothing found</p>
          )
        ) : null}
      </section>
    );
  };

  return (
    <div className="online">
      <p className="online-note" role="status">
        {note}
      </p>
      {sources.map(section)}
      <Dialog
        title={asking?.result.licence.name ?? "Licence"}
        isOpen={asking !== null}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
      >
        {asking ? (
          <>
            <p>{warningFor(asking.result.licence)}</p>
            <p className="online-actions">
              <Button onPress={() => setAsking(null)}>Cancel</Button>
              <Button variant="primary" onPress={() => void fetchIt(asking)}>
                {asking.how === "place" ? "Place" : "Keep"}
              </Button>
            </p>
          </>
        ) : null}
      </Dialog>
    </div>
  );
}
