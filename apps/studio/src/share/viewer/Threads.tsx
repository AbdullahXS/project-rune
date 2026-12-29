/**
 * Comment threads for a review, used by the team and by the client portal. Every action is
 * optional: a control appears only when the caller can carry it out. Typed text is kept until
 * the server has accepted it.
 */
import { useState } from "react";
import { ChangeList } from "./ChangeList.tsx";
import type { ObjectChange } from "./changes.ts";
import type { Spot } from "./DesignViewer.tsx";
import { type FilmSpot, momentText } from "./moments.ts";

/** What a comment is about: a place on a page, or a moment in a film. */
export type Place = Spot | FilmSpot;

/** The fields of a place as the server takes them. */
export function placeFields(place: Place | null) {
  const page = place && "page_id" in place ? place : null;
  const film = place && "start_ms" in place ? place : null;
  return {
    page_id: page?.page_id ?? null,
    node_id: page?.node_id ?? null,
    x: page?.x ?? null,
    y: page?.y ?? null,
    composition_id: film?.composition_id ?? null,
    start_ms: film?.start_ms ?? null,
    end_ms: film?.end_ms ?? null,
  };
}

export interface Comment {
  id: string;
  parent_id: string | null;
  author_name: string;
  body: string;
  created_at: string;
  edited_at: string | null;
  page_id: string | null;
  x: number | null;
  y: number | null;
  composition_id: string | null;
  start_ms: number | null;
  end_ms: number | null;
  resolved: boolean;
  /** What was changed for it, written down when it was resolved. */
  changed?: { objects: ObjectChange[]; total: number } | null | undefined;
  verified: boolean;
  deleted?: boolean;
  internal?: boolean;
  mine?: boolean;
}

export interface NewComment {
  body: string;
  parent_id: string | null;
  internal: boolean;
  spot: Place | null;
}

/** Roots in order, numbered like their pins. */
export function threads<T extends Comment>(comments: T[]) {
  return comments
    .filter((c) => !c.parent_id)
    .map((root, i) => ({
      root,
      number: i + 1,
      replies: comments.filter((c) => c.parent_id === root.id),
    }));
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A text box that keeps what was typed when sending fails. */
export function Composer({
  label,
  submitLabel,
  onSubmit,
  onCancel,
  internalOption,
  autoFocus,
}: {
  label: string;
  submitLabel: string;
  /** Resolves to an error message, or null when accepted. */
  onSubmit: (body: string, internal: boolean) => Promise<string | null>;
  onCancel?: (() => void) | undefined;
  internalOption?: boolean;
  autoFocus?: boolean;
}) {
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="th-compose"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || !body.trim()) return;
        setBusy(true);
        const problem = await onSubmit(body.trim(), internal);
        setBusy(false);
        setError(problem);
        if (!problem) setBody("");
      }}
    >
      <textarea
        aria-label={label}
        placeholder={label}
        value={body}
        maxLength={5000}
        rows={2}
        // biome-ignore lint/a11y/noAutofocus: opened by the person's own action
        autoFocus={autoFocus}
        onChange={(e) => setBody(e.target.value)}
      />
      {error ? (
        <p className="th-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="th-actions">
        {internalOption ? (
          <label>
            <input
              type="checkbox"
              checked={internal}
              onChange={(e) => setInternal(e.target.checked)}
            />
            Team only
          </label>
        ) : null}
        {onCancel ? (
          <button type="button" className="th-quiet" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
        <button type="submit" className="th-send" disabled={busy || !body.trim()}>
          {busy ? "Sending…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

export function Threads({
  comments,
  activeId,
  onSelect,
  onAdd,
  onResolve,
  onEdit,
  onDelete,
  draft,
  onDiscardDraft,
  internalOption = false,
}: {
  comments: Comment[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onAdd?: ((comment: NewComment) => Promise<string | null>) | undefined;
  onResolve?: ((id: string, resolved: boolean) => void) | undefined;
  onEdit?: ((id: string, body: string) => Promise<string | null>) | undefined;
  onDelete?: ((id: string) => void) | undefined;
  /** A pin placed on the design or a moment of the film, not yet written about. */
  draft: Place | null;
  onDiscardDraft: () => void;
  internalOption?: boolean;
}) {
  const [replying, setReplying] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const list = threads(comments);
  const here = draft && "start_ms" in draft ? `at ${momentText(draft)}` : "on this spot";
  const title = (c: Comment, n: number) =>
    c.start_ms !== null
      ? `${n} · ${momentText({ start_ms: c.start_ms, end_ms: c.end_ms })}`
      : `${c.x === null ? "Comment" : "Pin"} ${n}`;

  const item = (c: Comment) => (
    <div className="th-comment" key={c.id}>
      <p className="th-meta">
        <strong>{c.author_name}</strong>
        {c.verified ? null : <span title="Name typed by a visitor"> (unverified)</span>}
        <span> · {when(c.created_at)}</span>
        {c.edited_at && !c.deleted ? <span> · edited</span> : null}
        {c.internal ? <span className="th-tag">Team only</span> : null}
      </p>
      {editing?.id === c.id ? (
        <form
          className="th-compose"
          onSubmit={async (e) => {
            e.preventDefault();
            if (onEdit && editing.body.trim() && !(await onEdit(c.id, editing.body.trim())))
              setEditing(null);
          }}
        >
          <textarea
            aria-label="Edit comment"
            value={editing.body}
            onChange={(e) => setEditing({ id: c.id, body: e.target.value })}
          />
          <div className="th-actions">
            <button type="button" className="th-quiet" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="submit" className="th-send">
              Save
            </button>
          </div>
        </form>
      ) : (
        <p className="th-body">{c.deleted ? <em>Comment removed</em> : c.body}</p>
      )}
      {c.mine && !c.deleted && (onEdit || onDelete) && editing?.id !== c.id ? (
        <p className="th-own">
          {onEdit ? (
            <button type="button" onClick={() => setEditing({ id: c.id, body: c.body })}>
              Edit
            </button>
          ) : null}
          {onDelete ? (
            <button type="button" onClick={() => onDelete(c.id)}>
              Remove
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  );

  return (
    <div className="th">
      {onAdd && draft ? (
        <div className="th-thread" data-active>
          <p className="th-meta">New comment {here}</p>
          <Composer
            label={`Comment ${here}`}
            submitLabel="Add comment"
            autoFocus
            internalOption={internalOption}
            onCancel={onDiscardDraft}
            onSubmit={async (body, internal) => {
              const problem = await onAdd({ body, internal, parent_id: null, spot: draft });
              if (!problem) onDiscardDraft();
              return problem;
            }}
          />
        </div>
      ) : null}
      {list.length === 0 && !draft ? <p className="th-empty">No comments yet.</p> : null}
      <ol>
        {list.map(({ root, number, replies }) => (
          <li
            key={root.id}
            className="th-thread"
            data-active={root.id === activeId || undefined}
            data-resolved={root.resolved || undefined}
          >
            <div className="th-head">
              <button type="button" className="th-number" onClick={() => onSelect(root.id)}>
                {title(root, number)}
              </button>
              {root.resolved ? <span className="th-tag">Resolved</span> : null}
              {onResolve ? (
                <button type="button" onClick={() => onResolve(root.id, !root.resolved)}>
                  {root.resolved ? "Reopen" : "Resolve"}
                </button>
              ) : null}
            </div>
            {item(root)}
            {root.resolved && root.changed ? (
              root.changed.total ? (
                <ChangeList changes={root.changed.objects} total={root.changed.total} />
              ) : (
                <p className="th-meta">Nothing was changed</p>
              )
            ) : null}
            {replies.map(item)}
            {onAdd ? (
              replying === root.id ? (
                <Composer
                  label={`Reply to ${root.author_name}`}
                  submitLabel="Reply"
                  autoFocus
                  onCancel={() => setReplying(null)}
                  onSubmit={async (body) => {
                    const problem = await onAdd({
                      body,
                      internal: Boolean(root.internal),
                      parent_id: root.id,
                      spot: null,
                    });
                    if (!problem) setReplying(null);
                    return problem;
                  }}
                />
              ) : (
                <button type="button" className="th-reply" onClick={() => setReplying(root.id)}>
                  Reply
                </button>
              )
            ) : null}
          </li>
        ))}
      </ol>
      {onAdd && !draft ? (
        <Composer
          label="Add a general comment"
          submitLabel="Comment"
          internalOption={internalOption}
          onSubmit={(body, internal) => onAdd({ body, internal, parent_id: null, spot: null })}
        />
      ) : null}
    </div>
  );
}
