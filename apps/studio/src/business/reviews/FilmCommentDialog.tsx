/** What was said about one moment of the film, opened from its mark on the time line. */
import { useState } from "react";
import { useStore } from "zustand";
import { errorMessage } from "../../api/messages.ts";
import { momentText } from "../../share/viewer/moments.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { production } from "../query.ts";
import { formatDate, Notice } from "../ui.tsx";
import { type FilmComment, filmComment } from "./film-marks.ts";

export default function FilmCommentDialog({ onClose }: { onClose: () => void }) {
  const comments = useStore(filmComment, (s) => s.comments);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [first] = comments;
  if (!first) return null;
  const several = comments.length > 1;

  const resolve = async (c: FilmComment) => {
    setBusy(true);
    setProblem(null);
    const r = await production.reviews.resolve(c.orgId, c.reviewId, c.id, true);
    setBusy(false);
    if (!r.ok) return setProblem(errorMessage(r.error));
    const left = comments.filter((other) => other !== c);
    filmComment.setState((s) => ({ comments: left, changed: s.changed + 1 }));
    if (left.length === 0) onClose();
  };
  return (
    <Dialog
      title={several ? `${comments.length} comments` : momentText(first)}
      isOpen
      onOpenChange={(open) => !open && onClose()}
    >
      {comments.map((c) => (
        <section key={c.id} aria-label={`${c.author} at ${momentText(c)}`}>
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{c.body}</p>
          <p className="hint">
            {several ? `${momentText(c)} · ` : ""}
            {c.author} · round {c.round} · {formatDate(c.when)}
          </p>
          {several ? (
            <Button isDisabled={busy} onPress={() => void resolve(c)}>
              Resolve
            </Button>
          ) : null}
        </section>
      ))}
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      <div className="dialog-actions">
        <Button onPress={onClose}>Close</Button>
        <a className="btn" href={`#/b/${first.orgId}/reviews/${first.reviewId}`}>
          Open review
        </a>
        {several ? null : (
          <Button variant="primary" isDisabled={busy} onPress={() => void resolve(first)}>
            {busy ? "Working…" : "Resolve"}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
