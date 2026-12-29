/**
 * What became of the comments of earlier rounds: what was asked, what changed because of it, and
 * whether anything else is different. Pictures of both rounds come when somebody asks for them.
 */
import { type ReactNode, useCallback, useState } from "react";
import { ChangeList } from "./ChangeList.tsx";
import { ANSWER, elseChanged, type ObjectChange } from "./changes.ts";
import { momentText } from "./moments.ts";
import { PartPicture } from "./PartPicture.tsx";
import type { Design, Opened } from "./pages.ts";
import { useDesign } from "./use-design.ts";
import "./viewer.css";

export interface EarlierEntry {
  id: string;
  review_id: string;
  round: number;
  body: string;
  part: string;
  state: keyof typeof ANSWER;
  page_id: string | null;
  node_id: string | null;
  x: number | null;
  y: number | null;
  start_ms: number | null;
  end_ms: number | null;
  changes: ObjectChange[];
}

/** The design of the round shown, ready to be drawn. */
export interface RoundView {
  round: number;
  design: Design;
}

export interface RoundSource {
  /** The design of an earlier round. */
  open: (reviewId: string) => Promise<Opened>;
}

function Picture({ entry, view }: { entry: EarlierEntry; view: RoundView }) {
  const page = view.design.pages.find((p) => p.id === entry.page_id);
  return page ? (
    <PartPicture
      design={view.design}
      page={page}
      nodeId={entry.node_id}
      at={entry.x !== null && entry.y !== null ? { x: entry.x, y: entry.y } : null}
      caption={`Round ${view.round}`}
    />
  ) : (
    <p className="ea-none">Not in round {view.round}</p>
  );
}

/** Loaded only while the pictures are open. */
function Then({ entry, source }: { entry: EarlierEntry; source: RoundSource }) {
  const open = useCallback(() => source.open(entry.review_id), [source, entry.review_id]);
  const { design, problem } = useDesign(open);
  if (design) return <Picture entry={entry} view={{ round: entry.round, design }} />;
  return (
    <p className="ea-none" role="status">
      {problem ?? "Loading…"}
    </p>
  );
}

function Entry({
  entry,
  now,
  source,
  details,
}: {
  entry: EarlierEntry;
  now: RoundView | null;
  source: RoundSource;
  details: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="ea-entry">
      <p className="ea-state" data-state={entry.state}>
        {ANSWER[entry.state]}
      </p>
      <div>
        <p className="ea-asked">{entry.body}</p>
        <p className="ea-where">
          Round {entry.round}
          {entry.start_ms !== null
            ? ` · ${momentText({ start_ms: entry.start_ms, end_ms: entry.end_ms })}`
            : ""}
          {entry.part ? ` · ${entry.part}` : ""}
          {details}
        </p>
        <ChangeList changes={entry.changes} />
        {entry.page_id && now ? (
          <button
            type="button"
            className="ea-show"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "Hide pictures" : "Before and after"}
          </button>
        ) : null}
        {open && now ? (
          <div className="ea-pair">
            <Then entry={entry} source={source} />
            <Picture entry={entry} view={now} />
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function Earlier<T extends EarlierEntry>({
  entries,
  others,
  total,
  now,
  source,
  detailsOf,
}: {
  entries: T[];
  /** Changes that belong to none of the comments, perhaps not all of them; `total` counts all. */
  others: ObjectChange[];
  total: number;
  now: RoundView | null;
  /** Must stay the same between renders. */
  source: RoundSource;
  detailsOf?: (entry: T) => ReactNode;
}) {
  return (
    <div className="ea">
      {entries.length ? (
        <ul className="ea-list">
          {entries.map((e) => (
            <Entry key={e.id} entry={e} now={now} source={source} details={detailsOf?.(e)} />
          ))}
        </ul>
      ) : null}
      <p className="ea-else">{elseChanged(others, total, entries.length > 0)}</p>
    </div>
  );
}
