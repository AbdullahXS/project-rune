/**
 * Choose or drop a file and learn where it came from. The list on this device answers first; an
 * organisation adds what it knows of its deliveries. The file itself goes nowhere.
 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { navigate } from "../app/router.ts";
import { reportError } from "../engine/errors.ts";
import { Button, Dialog } from "../ui/primitives.tsx";
import { printsOf } from "./prints.ts";
import { forgetExports, listExports, MAX_EXPORTS } from "./record.ts";
import { type Answer, whichFile } from "./which.ts";
import "./which-file.css";

const STATE: Record<Answer["state"], string> = {
  same: "Design unchanged",
  changed: "Design changed since",
  removed: "The page is no longer in the project",
  gone: "The project is not on this device any more",
  unreadable: "The project cannot be read",
};

const size = (bytes: number) =>
  bytes < 1e6
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : bytes < 1e9
      ? `${(bytes / 1e6).toFixed(1)} MB`
      : `${(bytes / 1e9).toFixed(1)} GB`;
const pages = (parts: readonly string[]) =>
  parts.length > 3 ? `${parts.length} pages` : parts.join(", ");
const time = (at: string) =>
  new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function Found({ answer, onOpen }: { answer: Answer; onOpen: () => void }) {
  const { project, parts, file, inside, state } = answer;
  return (
    <li>
      <div>
        <strong>{project.name}</strong>
        {parts.length ? <span>{pages(parts)}</span> : null}
        <small>
          {inside
            ? `${inside}, in ${file.name}`
            : [file.name, file.format, size(file.size)].filter(Boolean).join(" · ")}
        </small>
        <small>Saved {time(file.at)}</small>
        <small>{STATE[state]}</small>
      </div>
      {state === "gone" ? null : (
        <Button aria-label={`Open ${project.name}`} onPress={onOpen}>
          Open
        </Button>
      )}
    </li>
  );
}

/** How many there are, and the way to be rid of them. */
function List({ asked, onCleared }: { asked: unknown; onCleared: () => void }) {
  const [count, setCount] = useState(0);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState("");
  const read = () =>
    listExports().then(
      (list) => setCount(list.length),
      (error) => void reportError(error, "list of exports"),
    );
  // Again with each answer: another window may have saved something since.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only then
  useEffect(() => void read(), [asked]);
  const clear = async () => {
    setProblem("");
    try {
      await forgetExports();
      onCleared();
    } catch (error) {
      reportError(error, "list of exports");
      setProblem("The list could not be cleared.");
    }
    setAsking(false);
    await read();
  };
  return (
    <div className="which-list">
      <p>
        {count
          ? `Rune remembers where the last ${count === 1 ? "file" : `${count} files`} you saved came from${count >= MAX_EXPORTS ? ", no more" : ""}. This list is on this device only.`
          : "Rune remembers where the files you save come from. This list is on this device only, and it is empty."}
      </p>
      {!count ? null : asking ? (
        <span>
          <Button onPress={() => setAsking(false)}>Keep</Button>
          <Button variant="danger" onPress={() => void clear()}>
            Clear
          </Button>
        </span>
      ) : (
        <Button onPress={() => setAsking(true)}>Clear list…</Button>
      )}
      {problem ? (
        <p role="alert" className="field-error">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

export default function WhichFile({
  onClose,
  deliveries,
}: {
  onClose: () => void;
  /** Asks the organisation about a SHA-256 and shows what it says. Throws words for a person. */
  deliveries?: (sha256: string) => Promise<ReactNode>;
}) {
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState<{ name: string; here: Answer[] } | null>(null);
  const [theirs, setTheirs] = useState<ReactNode>(null);
  const [error, setError] = useState("");
  /** Another file was chosen meanwhile, or the window closed. */
  const turn = useRef(0);
  useEffect(() => () => void turn.current++, []);

  const check = async (file: File | undefined) => {
    if (!file) return;
    const mine = ++turn.current;
    const now = () => mine === turn.current;
    setBusy(true);
    setError("");
    setAsked(null);
    setTheirs(null);
    try {
      const prints = await printsOf(file);
      const here = await whichFile(prints);
      if (now()) setAsked({ name: file.name, here });
      const found = await deliveries?.(prints.sha256);
      if (now()) setTheirs(found);
    } catch (e) {
      if (now()) setError(e instanceof Error ? e.message : "The file couldn't be read.");
    }
    if (now()) setBusy(false);
  };

  return (
    // Around the whole window: what is dropped beside the field is not opened by the page below.
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping is a second way; the input inside is the first
    <div
      className="which-drop"
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void check(e.dataTransfer.files[0]);
      }}
    >
      <Dialog title="Which file?" isOpen onOpenChange={(open) => !open && onClose()}>
        <div className="which">
          <label>
            Drop or choose a file
            <input
              type="file"
              onChange={(e) => {
                void check(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          {busy ? <p role="status">Checking…</p> : null}
          {asked ? (
            <section aria-label="Result" aria-live="polite">
              <p className="which-name">{asked.name}</p>
              {deliveries ? <h3>On this device</h3> : null}
              {asked.here.length ? (
                <ul>
                  {asked.here.map((answer) => (
                    <Found
                      key={answer.project.id}
                      answer={answer}
                      onOpen={() => {
                        onClose();
                        navigate({ name: "editor", id: answer.project.id });
                      }}
                    />
                  ))}
                </ul>
              ) : (
                <>
                  <p>Not known here</p>
                  <small>
                    A file is known when it was saved from a project on this device and nothing has
                    changed it since, not even another program.
                  </small>
                </>
              )}
              {theirs ? (
                <>
                  <h3>Deliveries</h3>
                  {theirs}
                </>
              ) : null}
            </section>
          ) : null}
          {error ? (
            <p role="alert" className="field-error">
              {error}
            </p>
          ) : null}
          <List
            asked={asked}
            onCleared={() => {
              turn.current++;
              setAsked(null);
              setTheirs(null);
              setBusy(false);
            }}
          />
        </div>
        <div className="dialog-actions">
          <Button onPress={onClose}>Close</Button>
        </div>
      </Dialog>
    </div>
  );
}
