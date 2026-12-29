/** The drawer with what colleagues say about this project. Clients never see it. */
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { More } from "../business/ui.tsx";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { useAuthDialog } from "../features/auth/auth-dialog-store.ts";
import { timeAgo } from "../features/projects/format.ts";
import { useSession } from "../sync/hooks.ts";
import { Button, IconButton, MenuItem, Segmented } from "../ui/primitives.tsx";
import { copyLink } from "./links.ts";
import { goTo, type Place, placeName, placeNow } from "./place.ts";
import { type ProjectComment, reword, say, settle, type Thread, takeBack, talk } from "./talk.ts";
import { WriteField } from "./WriteField.tsx";
import "./comments.css";

/** One comment or answer, and changing it. */
function Said({
  comment,
  onProblem,
}: {
  comment: ProjectComment;
  onProblem: (problem: string | null) => void;
}) {
  const me = useSession().user?.id;
  const { people = [], can_manage, can_comment } = useStore(talk, (s) => s.talk) ?? {};
  const [editing, setEditing] = useState(false);
  const mine = comment.author_id === me;
  if (comment.deleted_at) return <p className="hint">Removed</p>;
  return (
    <div className="cm-said">
      <header>
        <strong>{mine ? "You" : comment.author_name || "Member"}</strong>
        <time dateTime={comment.created_at}>
          {timeAgo(comment.created_at)}
          {comment.edited_at ? ", edited" : ""}
        </time>
        {can_comment && (mine || can_manage) && !editing ? (
          <More label="Comment actions">
            {mine ? (
              <MenuItem id="edit" onAction={() => setEditing(true)}>
                Edit
              </MenuItem>
            ) : null}
            <MenuItem
              id="remove"
              onAction={() => void takeBack(comment.id).then((r) => onProblem(r.problem))}
            >
              Remove
            </MenuItem>
          </More>
        ) : null}
      </header>
      {editing ? (
        <WriteField
          label="Edit comment"
          submit="Save"
          start={comment.body}
          people={people.filter((p) => p.user_id !== me)}
          focus={1}
          onCancel={() => setEditing(false)}
          onSend={async (body, mentions) => {
            const { problem } = await reword(comment.id, body, mentions);
            if (!problem) setEditing(false);
            return problem;
          }}
        />
      ) : (
        <p className="cm-body">{comment.body}</p>
      )}
    </div>
  );
}

function ThreadItem({ thread, open }: { thread: Thread; open: boolean }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const me = useSession().user?.id;
  const { people = [], can_comment, org_id } = useStore(talk, (s) => s.talk) ?? {};
  const remoteId = useStore(talk, (s) => s.remoteId);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const item = useRef<HTMLLIElement>(null);
  const { root, answers } = thread;
  const done = Boolean(root.resolved_at);
  useEffect(() => {
    if (open) item.current?.scrollIntoView({ block: "nearest" });
  }, [open]);

  return (
    <li ref={item} className="cm-thread" data-open={open ? "" : undefined}>
      <div className="cm-top">
        <button
          type="button"
          className="cm-place"
          aria-expanded={open}
          onClick={() => {
            talk.setState({ focus: open ? null : root.id });
            if (!open) goTo(store, root);
          }}
        >
          {placeName(doc, root)}
        </button>
        {can_comment ? (
          <Button
            variant="ghost"
            onPress={() => void settle(root.id, !done).then((r) => setProblem(r.problem))}
          >
            {done ? "Reopen" : "Done"}
          </Button>
        ) : null}
        {org_id && remoteId ? (
          <Button
            variant="ghost"
            onPress={() =>
              void copyLink({ org: org_id, comment: root.id }).then((ok) => {
                setCopied(ok);
                setProblem(ok ? null : "Copying was blocked by the browser.");
              })
            }
          >
            {copied ? "Copied" : "Copy link"}
          </Button>
        ) : null}
      </div>
      <Said comment={root} onProblem={setProblem} />
      {open || answers.length < 2 ? (
        answers.map((a) => <Said key={a.id} comment={a} onProblem={setProblem} />)
      ) : (
        <Button variant="ghost" onPress={() => talk.setState({ focus: root.id })}>
          {`${answers.length} answers`}
        </Button>
      )}
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      {can_comment ? (
        open ? (
          <WriteField
            label="Answer"
            submit="Answer"
            people={people.filter((p) => p.user_id !== me)}
            onSend={async (body, mentions) =>
              (await say({ body, mentions, parent_id: root.id })).problem
            }
          />
        ) : (
          <Button variant="ghost" onPress={() => talk.setState({ focus: root.id })}>
            Answer
          </Button>
        )
      ) : null}
    </li>
  );
}

function Comments() {
  const store = useEditorStore();
  const { threads, focus, writing, problem } = useStore(talk);
  const shared = useStore(talk, (s) => s.talk);
  const me = useSession().user?.id;
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => placeNow(s).page_id);
  const nodeId = useEditor((s) => placeNow(s).node_id);
  const place: Place = { page_id: pageId, node_id: nodeId };
  const [show, setShow] = useState<"open" | "done">("open");
  // A link or a mark on the canvas may lead to one that is done.
  const focused = threads.find((t) => t.root.id === focus);
  const focusedDone = focused && (focused.root.resolved_at ? "done" : "open");
  const led = useRef<string | null>(null);
  useEffect(() => {
    // Once for each: marking it done must not carry the list along.
    if (!focus) led.current = null;
    if (!focus || !focusedDone || led.current === focus) return;
    led.current = focus;
    setShow(focusedDone);
  }, [focus, focusedDone]);

  if (!shared)
    return problem ? <p className="hint">{problem}</p> : <p className="hint">Loading…</p>;
  const listed = threads.filter((t) => Boolean(t.root.resolved_at) === (show === "done")).reverse();
  return (
    <>
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      {shared.can_comment ? (
        <div className="cm-new">
          <p className="cm-on">On {placeName(doc, place)}</p>
          <WriteField
            label="Comment"
            submit="Comment"
            focus={writing}
            people={shared.people.filter((p) => p.user_id !== me)}
            onSend={async (body, mentions) => {
              const r = await say({ body, mentions, ...placeNow(store.getState()) });
              if (r.comment) talk.setState({ focus: r.comment.id });
              return r.problem;
            }}
          />
        </div>
      ) : null}
      {threads.length > 0 ? (
        <Segmented
          label="Which comments"
          value={show}
          onChange={setShow}
          options={[
            { id: "open", label: "Open" },
            { id: "done", label: "Done" },
          ]}
        />
      ) : null}
      {listed.length === 0 ? <p className="hint">No comments</p> : null}
      <ul className="cm-list">
        {listed.map((t) => (
          <ThreadItem key={t.root.id} thread={t} open={t.root.id === focus} />
        ))}
      </ul>
    </>
  );
}

export default function CommentsPanel({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const signedIn = useSession().status === "signedIn";
  const signIn = useAuthDialog((s) => s.show);
  const remoteId = useStore(talk, (s) => s.remoteId);
  const personal = useStore(talk, (s) => s.talk?.org_id === null);
  return (
    <aside
      className="extension-panel cm"
      aria-label="Comments"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onClose();
      }}
    >
      <header className="extension-head">
        <h2>Comments</h2>
        <IconButton icon={X} label="Close Comments" onPress={onClose} />
      </header>
      {!signedIn ? (
        <Button onPress={() => signIn("signIn")}>Sign in</Button>
      ) : !remoteId || personal ? (
        <>
          <p className="hint">Only you have this project.</p>
          <Button onPress={() => store.getState().openPanel("share")}>Share with your team</Button>
        </>
      ) : (
        <Comments />
      )}
    </aside>
  );
}
