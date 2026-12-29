import { useStore } from "zustand";
import { talk } from "./talk.ts";
import "./badge.css";

/** How many comments are open, in the button of the panel. */
export function CommentsBadge() {
  const open = useStore(talk, (s) => s.threads.filter((t) => !t.root.resolved_at).length);
  return open > 0 ? (
    <span className="cm-count">
      {open}
      <span className="sr-only"> open</span>
    </span>
  ) : null;
}
