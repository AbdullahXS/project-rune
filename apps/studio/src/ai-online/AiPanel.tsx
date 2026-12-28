/** Asking the online AI for something, looking at the answer, and taking what is good. */
import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "zustand";
import { Compare } from "../editor/generate/Compare.tsx";
import { useEditorStore } from "../editor/store-context.tsx";
import { Button, TextField } from "../ui/primitives.tsx";
import { type Answer, ask, LARGE, planFor } from "./client.ts";
import { AiProblem, isStop, wordsOf } from "./problem.ts";
import { accept, type Proposal, type Task, tryOut } from "./proposal.ts";
import Setup from "./Setup.tsx";
import { aiSettings, aiUsage } from "./settings.ts";
import type { Where } from "./targets.ts";
import { describePictures, PICTURES_AT_ONCE, pictureNodes } from "./tasks/alt.ts";
import { changeSelection } from "./tasks/change.ts";
import { suggestLook } from "./tasks/look.ts";
import { draftPage } from "./tasks/page.ts";
import { changeWords, TONES, type Way, wordNodes } from "./tasks/words.ts";
import { type Connection, getTransport } from "./transport.ts";
import "./ai-online.css";

const JOBS = [
  { id: "page", label: "Draft a page" },
  { id: "rewrite", label: "Rewrite text" },
  { id: "shorten", label: "Shorten text" },
  { id: "translate", label: "Translate text" },
  { id: "tone", label: "Change the tone of text" },
  { id: "alt", label: "Describe pictures" },
  { id: "look", label: "Suggest colours and type" },
  { id: "change", label: "Change the selection" },
] as const;
type Job = (typeof JOBS)[number]["id"];

const WISH: Record<Job, { label: string; placeholder?: string } | null> = {
  page: { label: "What is the page about?", placeholder: "A bakery in Leeds that delivers bread" },
  rewrite: { label: "Wishes (optional)" },
  shorten: { label: "Wishes (optional)" },
  translate: { label: "Language", placeholder: "French" },
  tone: null,
  alt: { label: "Wishes (optional)" },
  look: { label: "How should it feel?", placeholder: "Calm and expensive, for a watchmaker" },
  change: { label: "What should change?", placeholder: "Make the headline larger and centred" },
};

// biome-ignore lint/suspicious/noExplicitAny: each task checks its own answer
type AnyTask = Task<any>;
const number = (n: number) => n.toLocaleString("en-GB");

function startWith(where: Where): Job {
  if (where.selected.length > 0) return "change";
  const root = where.doc.pages[where.activePageId]?.rootId;
  return root && where.doc.nodes[root]?.children.length === 0 ? "page" : "rewrite";
}

function subject(job: Job, where: Where): string {
  const several = (n: number, one: string, more: string) =>
    n === 1 ? one : `${number(n)} ${more}`;
  const on = where.selected.length > 0 ? "in the selection" : "on this page";
  if (job === "alt") {
    const n = pictureNodes(where).length;
    const first = n > PICTURES_AT_ONCE ? `, ${PICTURES_AT_ONCE} at a time` : "";
    return `${several(n, "1 picture", "pictures")} ${on}${first}`;
  }
  if (job === "change") {
    return where.selected.length === 0
      ? "Select what to change first."
      : several(where.selected.length, "1 element selected", "elements selected");
  }
  if (job === "page" || job === "look") return "";
  return `${several(wordNodes(where).length, "1 text", "texts")} ${on}`;
}

function Sent({ task }: { task: AnyTask }) {
  return (
    <details className="ai-sent">
      <summary>What is sent</summary>
      {task.pictures.map((p) => (
        <img key={p.base64.slice(-40)} src={`data:${p.mime};base64,${p.base64}`} alt="To be sent" />
      ))}
      {/* Long texts scroll, so the keyboard has to reach them. */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area needs a place in the order */}
      <pre tabIndex={0}>{task.text}</pre>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area needs a place in the order */}
      <pre tabIndex={0}>{task.rules}</pre>
    </details>
  );
}

export default function AiPanel() {
  const store = useEditorStore();
  const doc = useStore(store, (s) => s.doc);
  const selected = useStore(store, (s) => s.selected);
  const componentId = useStore(store, (s) => s.componentId);
  const activePageId = useStore(store, (s) => s.activePageId);
  const where = useMemo<Where>(
    () => ({ doc, selected, componentId, activePageId }),
    [doc, selected, componentId, activePageId],
  );
  const settings = useStore(aiSettings);
  const usage = useStore(aiUsage);
  const [connection, setConnection] = useState<Connection | null | undefined>(undefined);
  const [setup, setSetup] = useState(false);
  const [job, setJob] = useState<Job>(() => startWith(where));
  const [wish, setWish] = useState("");
  const [tone, setTone] = useState<string>(TONES[0]);
  /** Ready, waiting for the person to agree to its size. */
  const [ready, setReady] = useState<{ task: AnyTask; where: Where } | null>(null);
  const [letters, setLetters] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<{ proposal: Proposal; answer: Answer<unknown> } | null>(
    null,
  );
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const work = useRef<AbortController | null>(null);

  useEffect(() => {
    if (setup) return;
    void getTransport()
      .then((t) => t.connection())
      .then(setConnection, () => setConnection(null));
  }, [setup]);
  useEffect(() => () => work.current?.abort(), []);

  const make = (at: Where, signal: AbortSignal): AnyTask | Promise<AnyTask> => {
    if (job === "page") return draftPage(at, wish);
    if (job === "alt") return describePictures(at, wish, signal);
    if (job === "look") return suggestLook(at, wish);
    if (job === "change") return changeSelection(at, wish);
    return changeWords(at, job as Way, job === "tone" ? tone : wish);
  };

  const send = async (task: AnyTask, signal: AbortSignal) => {
    setReady(null);
    setLetters(0);
    const answer = await ask(task, signal, setLetters);
    const proposal = task.propose(answer.value);
    setResult({ proposal, answer });
    setKept(
      new Set(proposal.choices.slice(0, proposal.pick === "one" ? 1 : undefined).map((c) => c.id)),
    );
  };
  const run = async (job: (signal: AbortSignal) => Promise<void>) => {
    work.current?.abort();
    const own = new AbortController();
    work.current = own;
    setProblem(null);
    setResult(null);
    setLetters(0);
    try {
      await job(own.signal);
    } catch (error) {
      if (!isStop(error)) setProblem(wordsOf(error));
    } finally {
      if (work.current === own) {
        work.current = null;
        setLetters(null);
      }
    }
  };
  const start = () =>
    run(async (signal) => {
      if (settings.model?.pictures === false && job === "alt") {
        throw new AiProblem("This model cannot look at pictures. Choose another.");
      }
      const task = await make(where, signal);
      const plan = planFor(task);
      if (plan.question > LARGE || task.pictures.length > 0) setReady({ task, where });
      else await send(task, signal);
    });

  const plan = useMemo(() => {
    if (!ready) return null;
    try {
      return planFor(ready.task);
    } catch {
      return null;
    }
  }, [ready]);

  const chosen = result?.proposal.choices.filter((c) => kept.has(c.id)) ?? [];
  // biome-ignore lint/correctness/useExhaustiveDependencies: `chosen` follows from these two
  const tried = useMemo(
    () => (result && chosen.length > 0 ? tryOut(result.proposal.base, chosen) : null),
    [result, kept],
  );
  const apply = () => {
    if (!result) return;
    try {
      accept(store, result.proposal, chosen);
      setResult(null);
      setWish("");
    } catch (error) {
      setProblem(wordsOf(error));
    }
  };

  if (setup) return <Setup onClose={() => setSetup(false)} />;
  if (connection === undefined) return null;
  if (!connection || !settings.model) {
    return (
      <div className="ai-panel">
        <p className="hint">
          {settings.model
            ? "Enter your key again. This browser forgets it when the tab closes or reloads."
            : "Choose a service and a model first."}
        </p>
        <Button onPress={() => setSetup(true)}>Set up</Button>
      </div>
    );
  }

  const busy = letters !== null;
  const field = WISH[job];
  const about = subject(job, where);
  const host = new URL(connection.base).host;
  return (
    <div className="ai-panel">
      <form
        className="ai-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void start();
        }}
      >
        <label className="field">
          <span className="field-label">Task</span>
          <select
            className="input"
            value={job}
            disabled={busy}
            onChange={(e) => {
              setJob(e.target.value as Job);
              setReady(null);
              setResult(null);
              setProblem(null);
            }}
          >
            {JOBS.map((j) => (
              <option key={j.id} value={j.id}>
                {j.label}
              </option>
            ))}
          </select>
        </label>
        {job === "tone" ? (
          <label className="field">
            <span className="field-label">Tone</span>
            <select className="input" value={tone} onChange={(e) => setTone(e.target.value)}>
              {TONES.map((t) => (
                <option key={t} value={t}>
                  {t[0]?.toUpperCase() + t.slice(1)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {field ? (
          <TextField
            label={field.label}
            {...(field.placeholder && { placeholder: field.placeholder })}
            multiline={job === "page" || job === "change"}
            value={wish}
            onChange={(text) => {
              setWish(text);
              setReady(null);
            }}
          />
        ) : null}
        {about ? <p className="hint">{about}</p> : null}
        {ready ? null : busy ? (
          <div className="row ai-busy">
            <Button onPress={() => work.current?.abort()}>Stop</Button>
            <span className="hint" role="status">
              {letters > 0 ? `Writing, ${number(letters)} characters` : "Waiting for an answer"}
            </span>
          </div>
        ) : (
          <Button type="submit" variant={result ? "default" : "primary"}>
            {result ? "Ask again" : "Ask"}
          </Button>
        )}
      </form>

      {ready && !busy ? (
        <section className="ai-part" aria-label="Before sending">
          <p>
            {plan
              ? `About ${number(plan.question)} tokens go to ${host}. With the answer it can be up to ${number(plan.most)}.`
              : "This is over your limit."}
          </p>
          <Sent task={ready.task} />
          <div className="row">
            <Button
              variant="primary"
              autoFocus
              isDisabled={!plan}
              onPress={() => void run((signal) => send(ready.task, signal))}
            >
              Send
            </Button>
            <Button onPress={() => setReady(null)}>Cancel</Button>
          </div>
        </section>
      ) : null}

      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}

      {result ? (
        <section className="ai-part" aria-label="Suggestions">
          {result.proposal.choices.length > 1 || result.proposal.pick === "many" ? (
            <ul className="ai-choices">
              {result.proposal.choices.map((c) => (
                <li key={c.id}>
                  <label>
                    <input
                      type={result.proposal.pick === "one" ? "radio" : "checkbox"}
                      name="ai-choice"
                      checked={kept.has(c.id)}
                      onChange={(e) => {
                        const next = new Set(result.proposal.pick === "one" ? [] : kept);
                        if (e.target.checked) next.add(c.id);
                        else next.delete(c.id);
                        setKept(next);
                      }}
                    />
                    <span className="ai-choice">
                      <span className="ai-title">{c.before === c.title ? null : c.title}</span>
                      {c.before ? <del>{c.before}</del> : null}
                      {c.after ? <span>{c.after}</span> : null}
                      {c.colours ? (
                        <span className="ai-colours" aria-hidden>
                          {c.colours.map((hex) => (
                            <i key={hex} style={{ background: hex }} />
                          ))}
                        </span>
                      ) : null}
                      {c.note ? <em>{c.note}</em> : null}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
          {tried && "doc" in tried ? (
            <Compare
              sides={[
                {
                  label: "Now",
                  doc: result.proposal.base,
                  pageId: result.proposal.base.pages[result.proposal.pageId]
                    ? result.proposal.pageId
                    : activePageId,
                },
                { label: "Suggested", doc: tried.doc, pageId: result.proposal.pageId },
              ]}
            />
          ) : null}
          {tried && "problem" in tried ? <p className="field-error">{tried.problem}</p> : null}
          {result.proposal.left ? (
            <p className="hint">{number(result.proposal.left)} did not fit and were left out.</p>
          ) : null}
          <div className="row">
            <Button variant="primary" isDisabled={!tried || "problem" in tried} onPress={apply}>
              Apply
            </Button>
            <Button onPress={() => setResult(null)}>Discard</Button>
          </div>
        </section>
      ) : null}

      <footer className="ai-foot">
        <span className="hint">
          {result
            ? `${result.answer.counted ? "" : "About "}${number(result.answer.used)} tokens used. `
            : ""}
          {number(usage.tokens)} of {number(settings.perMonth)} this month. {settings.model.name}
        </span>
        <Button variant="ghost" isDisabled={busy} onPress={() => setSetup(true)}>
          Settings
        </Button>
      </footer>
    </div>
  );
}
