/**
 * Results from online sources for the last submitted search. Nothing is asked of any source until
 * `query` holds words the person has submitted.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useEditorStore } from "../../editor/store-context.tsx";
import { Button, Dialog, Segmented } from "../../ui/primitives.tsx";
import { type Target, targetOf } from "../fit/frame.ts";
import { order, reason } from "../fit/measure.ts";
import { keyOf, usePictures } from "../fit/use-pictures.ts";
import type { StockKind } from "../kinds.ts";
import { useTry } from "../try/use-try.ts";
import { duration, Listen } from "./Listen.tsx";
import { warningFor } from "./licence.ts";
import { OnlineError } from "./net.ts";
import { usePreviews } from "./previews.ts";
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

export default function OnlineResults({
  kind,
  query,
  onTrying,
  onPlacedInFrame,
}: {
  kind: StockKind;
  query: string;
  /** A result is being shown in the design: the panel makes way for it. */
  onTrying: (trying: boolean) => void;
  /** It went into the selected frame: the panel goes, to show it. */
  onPlacedInFrame: () => void;
}) {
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
  // Chosen when the panel opened: what is selected does not change while it is open.
  const [target] = useState<Target | null>(() => (kind === "pictures" ? targetOf(store) : null));
  const [view, setView] = useState<"fit" | "source">("fit");
  const previews = usePreviews(key);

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

  const answers = found.key === key ? found.answers : new Map<string, Answer>();
  // Every picture found, the sources taking turns, so that none leads for being quicker.
  const pictures = useMemo(() => {
    if (kind !== "pictures" || found.key !== key) return [];
    const lists = sourcesFor(kind).map((source) => {
      const answer = found.answers.get(source.id);
      return answer?.state === "done" ? answer.results : [];
    });
    const longest = Math.max(0, ...lists.map((l) => l.length));
    return Array.from({ length: longest }, (_, i) => lists.flatMap((l) => l[i] ?? [])).flat();
  }, [kind, found, key]);
  const seen = usePictures(pictures, target, previews);
  const attempting = useTry(target, previews, onTrying);
  const ranked = useMemo(() => order(pictures, (r) => seen.get(keyOf(r))?.fit), [pictures, seen]);
  // The order stands still while results are being tried.
  const held = useRef<Result[]>([]);
  if (!attempting.trying) held.current = ranked;
  const best = target !== null && view === "fit";

  if (!asked || !sources.length) return null;
  if (!online) return <p className="hint online-note">Offline</p>;

  const fetchIt = async ({ result, how }: Choice) => {
    attempting.stop();
    setAsking(null);
    setWorking(`${result.source}:${result.id}`);
    setNote(`Downloading ${result.name}`);
    const signal = downloads.current?.signal;
    try {
      await take(store, result, how, { signal }, target);
      if (how === "place" && target) return onPlacedInFrame();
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
    const id = keyOf(result);
    const by = [result.seconds && duration(result.seconds), result.author, result.licence.name]
      .filter(Boolean)
      .join(" · ");
    const place = canPlace(result);
    const known = seen.get(id);
    const why = best ? reason(known?.fit) : "";
    const thumb =
      result.kind === "sound" ? (
        <Listen result={result} />
      ) : (
        <Thumb result={result} previews={previews} />
      );
    const where = target ? "in frame" : result.seconds ? "in film" : "on page";
    return (
      <li
        key={id}
        className="online-item"
        title={[result.name, by, result.caution].filter(Boolean).join("\n")}
      >
        {target && place ? (
          <button
            type="button"
            className="online-try"
            data-try=""
            aria-label={`Try ${result.name}`}
            disabled={working !== null}
            onFocus={() => attempting.show(result)}
            onClick={() => choose({ result, how: "place" })}
          >
            {thumb}
          </button>
        ) : (
          thumb
        )}
        {why ? <span className="online-why">{why}</span> : null}
        {known?.usedBefore ? (
          <span className="online-used" title={`Used before: ${known.usedBefore}`}>
            Used before: {known.usedBefore}
          </span>
        ) : null}
        <span className="online-name">{result.name}</span>
        <span className="online-by">{by}</span>
        {result.caution ? <span className="online-by">{result.caution}</span> : null}
        <span className="online-actions">
          {place ? (
            <Button
              variant="ghost"
              aria-label={`Place ${result.name} ${where}`}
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

  const waiting = sources.some((s) => (answers.get(s.id)?.state ?? "waiting") === "waiting");
  const merged = (
    <section aria-label="Best fit" aria-busy={waiting}>
      {sources.map((source) => {
        const answer = answers.get(source.id);
        return answer?.state === "failed" ? (
          <p key={source.id} className="online-failed">
            {source.name}: {answer.message}
            <Button variant="ghost" onPress={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </p>
        ) : null;
      })}
      {held.current.length ? (
        <ul className="online-grid">{held.current.map(item)}</ul>
      ) : (
        <p className="hint">{waiting ? "Searching…" : "Nothing found"}</p>
      )}
    </section>
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: arrows and Escape, for the buttons inside
    <div className="online" onKeyDown={attempting.onKeyDown} onBlur={attempting.onBlur}>
      <p className="online-note" role="status">
        {note}
      </p>
      {target ? (
        <Segmented
          label="Order"
          value={view}
          onChange={setView}
          options={[
            { id: "fit", label: "Best fit" },
            { id: "source", label: "By source" },
          ]}
        />
      ) : null}
      {best ? merged : sources.map(section)}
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
