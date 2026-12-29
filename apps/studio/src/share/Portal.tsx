/** What a client sees from a link: a review to respond to, or files to collect. */
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import {
  message,
  type ShareApi,
  type Shared,
  type SharedComment,
  type SharedEarlier,
} from "./api.ts";
import { ItemPreview, nameOf } from "./ItemPreview.tsx";
import { DesignViewer } from "./viewer/DesignViewer.tsx";
import { Earlier } from "./viewer/Earlier.tsx";
import { FilmReview } from "./viewer/FilmReview.tsx";
import { openPages } from "./viewer/pages.ts";
import { type NewComment, type Place, placeFields, Threads, threads } from "./viewer/Threads.tsx";
import { CannotShow, useDesign } from "./viewer/use-design.ts";
import "./portal.css";

interface Who {
  name: string;
  email: string;
}

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "long" });
const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function Shell({
  from,
  contact,
  privacy,
  badge,
  children,
}: {
  from?: string | undefined;
  /** Of the organisation that sent the link. */
  contact?: string;
  privacy?: string;
  /** The plan decides whether the client sees what made the page. */
  badge?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="sp">
      <header className="sp-head">
        <span className="sp-from">{from ?? "Shared with you"}</span>
      </header>
      <main>{children}</main>
      {badge || contact || privacy ? (
        <footer className="sp-badge">
          {contact ? <a href={`mailto:${contact}`}>Contact {from}</a> : null}
          {privacy ? (
            <a href={privacy} target="_blank" rel="noopener noreferrer">
              Privacy
            </a>
          ) : null}
          {badge ? <span>Made with Rune</span> : null}
        </footer>
      ) : null}
    </div>
  );
}

/** A named link speaks for its recipient; anyone else says who they are. */
function Identity({ who, onChange }: { who: Who; onChange: (who: Who) => void }) {
  return (
    <fieldset className="sp-who">
      <legend>Who is responding?</legend>
      <label>
        Your name
        <input
          value={who.name}
          autoComplete="name"
          maxLength={200}
          onChange={(e) => onChange({ ...who, name: e.target.value })}
        />
      </label>
      <label>
        Your email
        <input
          type="email"
          value={who.email}
          autoComplete="email"
          maxLength={320}
          onChange={(e) => onChange({ ...who, email: e.target.value })}
        />
      </label>
    </fieldset>
  );
}

function ReviewView({
  api,
  shared,
  who,
  setWho,
  reload,
}: {
  api: ShareApi;
  shared: Shared;
  who: Who;
  setWho: (who: Who) => void;
  reload: () => Promise<void>;
}) {
  const review = shared.review as NonNullable<Shared["review"]>;
  const can = (p: "comment" | "approve") => shared.permissions.includes(p);
  const [waiting, setWaiting] = useState(false);
  const [comments, setComments] = useState<SharedComment[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [draft, setDraft] = useState<Place | null>(null);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [decided, setDecided] = useState<"approved" | "changes_requested" | null>(null);
  const [busy, setBusy] = useState(false);
  const [earlier, setEarlier] = useState<SharedEarlier | null>(null);
  const rounds = useMemo(
    () => ({
      open: async (round = "") => {
        const r = await api.pages(round);
        if (!r.ok) {
          if (!round) setWaiting(r.code === "client_view_missing");
          throw new CannotShow(message(r));
        }
        return openPages(r.data.pages, async (name) => {
          const file = await api.pageFile(name, round);
          return file.ok ? file.data : null;
        });
      },
    }),
    [api],
  );
  const own = useCallback(() => rounds.open(), [rounds]);
  const shown = useDesign(own);
  const films = useMemo(
    () => ({
      ask: async (id: string, ticket: string | null) => {
        const r = await api.film(id, ticket);
        return r.ok ? r.data : null;
      },
      address: api.playAddress,
    }),
    [api],
  );
  const open = review.status === "open";
  const writable = review.status !== "superseded" && review.status !== "cancelled";

  const loadComments = useCallback(async () => {
    const r = await api.comments();
    if (r.ok) setComments(r.data);
    else setProblem(message(r));
  }, [api]);
  useEffect(() => {
    void loadComments();
  }, [loadComments]);
  useEffect(() => {
    if (review.round < 2) return;
    void api.earlier().then((r) => (r.ok ? setEarlier(r.data) : setProblem(message(r))));
  }, [api, review.round]);

  const identity = () => ({
    name: who.name.trim() || null,
    email: who.email.trim() || null,
  });

  const add = async (c: NewComment) => {
    const r = await api.comment({
      body: c.body,
      parent_id: c.parent_id,
      ...placeFields(c.spot),
      ...identity(),
    });
    if (!r.ok) return message(r);
    await loadComments();
    return null;
  };

  const decide = async (decision: "approved" | "changes_requested") => {
    if (decision === "changes_requested" && !note.trim())
      return setProblem("Say what you would like changed.");
    setBusy(true);
    setProblem(null);
    const r = await api.decide({ decision, note: note.trim(), ...identity() });
    setBusy(false);
    if (!r.ok) return setProblem(message(r));
    setDecided(r.data.decision);
    setNote("");
    await reload();
  };

  const pins = useMemo(
    () => threads(comments).map(({ root, number }) => ({ ...root, label: number })),
    [comments],
  );

  const status = {
    open: "Waiting for your response",
    approved: "Approved",
    changes_requested: "Changes requested",
    superseded: "A newer version replaced this one",
    cancelled: "This review was cancelled",
  }[review.status];

  return (
    <>
      <div className="sp-title">
        <h1>{review.title}</h1>
        <p>
          {review.project_name} · round {review.round}
          {review.due_date && open ? ` · please respond by ${date(review.due_date)}` : ""}
        </p>
        <p className="sp-status" data-status={review.status} role="status">
          {status}
        </p>
      </div>
      {!shared.recipient_name && (can("comment") || (can("approve") && open)) ? (
        <Identity who={who} onChange={setWho} />
      ) : null}
      {earlier && earlier.since !== null ? (
        <section className="sp-earlier" aria-labelledby="sp-earlier">
          <h2 id="sp-earlier">
            {earlier.entries.length ? "Your earlier comments" : `Since round ${earlier.since}`}
          </h2>
          <Earlier
            entries={earlier.entries}
            others={earlier.others}
            total={earlier.total}
            now={shown.design ? { round: review.round, design: shown.design } : null}
            source={rounds}
          />
        </section>
      ) : null}
      <div className="sp-review">
        <div>
          <FilmReview
            films={review.films}
            round={review.round}
            source={films}
            comments={comments}
            activeId={active}
            onSelect={setActive}
            draft={draft}
            onMark={can("comment") && writable ? setDraft : undefined}
            design={shown.design?.pages.length !== 0}
          >
            {shown.design?.pages.length ? (
              <DesignViewer
                design={shown.design}
                pins={pins}
                activeId={active}
                onSelect={setActive}
                onPlace={can("comment") && writable ? setDraft : undefined}
                draft={draft && "page_id" in draft ? draft : null}
              />
            ) : (
              <div className="sp-wait" role="status">
                <p>{shown.problem ?? "Loading the design…"}</p>
                {waiting ? <p>Questions? Ask {shared.organisation_name}.</p> : null}
              </div>
            )}
          </FilmReview>
        </div>
        <section aria-labelledby="sp-comments">
          <h2 id="sp-comments">Comments</h2>
          <Threads
            comments={comments}
            activeId={active}
            onSelect={setActive}
            onAdd={can("comment") && writable ? add : undefined}
            draft={draft}
            onDiscardDraft={() => setDraft(null)}
          />
        </section>
      </div>
      {decided ? (
        <p className="sp-done" role="status">
          {decided === "approved"
            ? "Thank you. Your approval is recorded."
            : "Thank you. Your request for changes is recorded."}
        </p>
      ) : null}
      {problem ? (
        <p className="sp-error" role="alert">
          {problem}
        </p>
      ) : null}
      {can("approve") && open && !decided && !waiting ? (
        <section className="sp-decide" aria-label="Your decision">
          <label>
            Note to the team (required when asking for changes)
            <textarea
              value={note}
              rows={3}
              maxLength={5000}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div>
            <button type="button" disabled={busy} onClick={() => void decide("changes_requested")}>
              Request changes
            </button>
            <button
              type="button"
              className="sp-primary"
              disabled={busy}
              onClick={() => void decide("approved")}
            >
              Approve
            </button>
          </div>
        </section>
      ) : null}
    </>
  );
}

function DeliveryView({
  api,
  shared,
  who,
  setWho,
  reload,
}: {
  api: ShareApi;
  shared: Shared;
  who: Who;
  setWho: (who: Who) => void;
  reload: () => Promise<void>;
}) {
  const delivery = shared.delivery as NonNullable<Shared["delivery"]>;
  const canDownload = shared.permissions.includes("download");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [received, setReceived] = useState<string | null>(null);

  const fetchFile = async (
    key: string,
    name: string,
    get: () => ReturnType<ShareApi["archive"]>,
  ) => {
    setBusy(key);
    setProblem(null);
    const r = await get();
    setBusy(null);
    if (r.ok) save(r.data, name);
    else setProblem(message(r));
  };

  return (
    <>
      <div className="sp-title">
        <h1>{delivery.title}</h1>
        <p>
          {delivery.items.length} {delivery.items.length === 1 ? "file" : "files"} · sent{" "}
          {date(delivery.sent_at)} · available until {date(shared.expires_at)}
        </p>
        {delivery.message ? <p className="sp-message">{delivery.message}</p> : null}
      </div>
      {delivery.replaced_at ? (
        <div className="sp-replaced" role="status">
          <span>Replaced on {date(delivery.replaced_at)}</span>
          <button
            type="button"
            className="sp-primary"
            onClick={() => {
              api.openLatest();
              void reload();
            }}
          >
            Open the new version
          </button>
        </div>
      ) : null}
      {problem ? (
        <p className="sp-error" role="alert">
          {problem}
        </p>
      ) : null}
      {canDownload && delivery.archive_ready ? (
        <button
          type="button"
          className="sp-primary sp-all"
          disabled={busy !== null}
          onClick={() => void fetchFile("all", `${delivery.title}.zip`, api.archive)}
        >
          {busy === "all" ? "Downloading…" : "Download everything (.zip)"}
        </button>
      ) : canDownload ? (
        <p role="status">The single download is still being packed. Reload in a moment.</p>
      ) : (
        <p>View only</p>
      )}
      <ul className="sp-files">
        {delivery.items.map((item) => (
          <li key={item.id}>
            <ItemPreview api={api} item={item} />
            <div>
              <strong>{item.path}</strong>
              <span>
                {item.format.toUpperCase()}
                {item.width && item.height ? ` · ${item.width} × ${item.height}` : ""} ·{" "}
                {size(item.bytes)} ·{" "}
                {item.approval_status === "approved" ? "Approved" : "Not approved"}
              </span>
              {item.renewed_at ? (
                <span className="sp-new">New version, sent {date(item.renewed_at)}</span>
              ) : null}
            </div>
            {canDownload ? (
              <button
                type="button"
                aria-label={`Download ${nameOf(item)}`}
                disabled={busy !== null}
                onClick={() => void fetchFile(item.id, nameOf(item), () => api.item(item.id))}
              >
                {busy === item.id ? "…" : "Download"}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {received ? (
        <p className="sp-done" role="status">
          Receipt confirmed on {new Date(received).toLocaleString()}. Thank you.
        </p>
      ) : canDownload ? (
        <section
          className={shared.recipient_name ? "sp-decide sp-receipt" : "sp-decide"}
          aria-label="Confirm receipt"
        >
          {shared.recipient_name ? null : <Identity who={who} onChange={setWho} />}
          <div>
            <button
              type="button"
              className="sp-primary"
              onClick={async () => {
                setProblem(null);
                const r = await api.receipt({
                  name: who.name.trim() || null,
                  email: who.email.trim() || null,
                });
                if (r.ok) setReceived(r.data.received_at);
                else setProblem(message(r));
              }}
            >
              Confirm receipt
            </button>
          </div>
        </section>
      ) : null}
    </>
  );
}

export function Portal({ api }: { api: ShareApi | null }) {
  const [shared, setShared] = useState<Shared | null>(null);
  const [failure, setFailure] = useState<{ code: string } | null>(
    api ? null : { code: "not_found" },
  );
  const [passcode, setPasscode] = useState("");
  const [who, setWho] = useState<Who>({ name: "", email: "" });

  const load = useCallback(async () => {
    if (!api) return;
    const r = await api.describe();
    if (r.ok) {
      setShared(r.data);
      setFailure(null);
    } else setFailure(r);
  }, [api]);
  useEffect(() => void load(), [load]);

  useEffect(() => {
    document.title = shared
      ? `${shared.review?.title ?? shared.delivery?.title} · ${shared.organisation_name}`
      : "Shared with you";
  }, [shared]);

  if (failure && ["passcode_required", "wrong_passcode", "passcode_locked"].includes(failure.code))
    return (
      <Shell>
        <form
          className="sp-gate"
          onSubmit={(e) => {
            e.preventDefault();
            api?.setPasscode(passcode);
            void load();
          }}
        >
          <h1>This link is protected</h1>
          <p role={failure.code === "passcode_required" ? undefined : "alert"}>
            {message(failure)}
          </p>
          <label>
            Passcode
            <input
              type="password"
              value={passcode}
              autoComplete="off"
              onChange={(e) => setPasscode(e.target.value)}
            />
          </label>
          <button type="submit" className="sp-primary" disabled={!passcode}>
            Open
          </button>
        </form>
      </Shell>
    );
  if (failure)
    return (
      <Shell>
        <div className="sp-gate">
          <h1>{failure.code === "not_found" ? "This link isn't available" : "Not loaded"}</h1>
          <p role="alert">{message(failure)}</p>
          {failure.code === "not_found" ? (
            <p>Ask the person who sent it for a new one.</p>
          ) : (
            <button type="button" onClick={() => void load()}>
              Try again
            </button>
          )}
        </div>
      </Shell>
    );
  if (!shared || !api)
    return (
      <Shell>
        <p role="status">Opening…</p>
      </Shell>
    );
  return (
    <Shell
      from={shared.organisation_name}
      contact={shared.contact_email}
      privacy={shared.privacy_url}
      badge={shared.show_platform_badge}
    >
      {shared.kind === "review" ? (
        <ReviewView api={api} shared={shared} who={who} setWho={setWho} reload={load} />
      ) : (
        <DeliveryView
          key={shared.delivery?.sent_at}
          api={api}
          shared={shared}
          who={who}
          setWho={setWho}
          reload={load}
        />
      )}
    </Shell>
  );
}
