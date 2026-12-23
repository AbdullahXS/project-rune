/**
 * Comment threads for a review, used by the team and by the client portal. Every action is
 * optional: a control appears only when the caller can carry it out. Typed text is kept until
 * the server has accepted it.
 */
import { useState } from "react";
import type { Spot } from "./DesignViewer.tsx";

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
  resolved: boolean;
  verified: boolean;
  deleted?: boolean;
  internal?: boolean;
  mine?: boolean;
}

export interface NewComment {
  body: string;
  parent_id: string | null;
  internal: boolean;
  spot: Spot | null;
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
  /** A pin placed on the design and not yet written. */
  draft: Spot | null;
  onDiscardDraft: () => void;
  internalOption?: boolean;
}) {
  const [replying, setReplying] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const list = threads(comments);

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
          <p className="th-meta">New comment on this spot</p>
          <Composer
            label="Comment on this spot"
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
                {root.x === null ? `Comment ${number}` : `Pin ${number}`}
              </button>
              {root.resolved ? <span className="th-tag">Resolved</span> : null}
              {onResolve ? (
                <button type="button" onClick={() => onResolve(root.id, !root.resolved)}>
                  {root.resolved ? "Reopen" : "Resolve"}
                </button>
              ) : null}
            </div>
            {item(root)}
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
