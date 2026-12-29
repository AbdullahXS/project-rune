import type { Session } from "./session.ts";

/** The film that is open, for commands that begin outside of it. */
let open: Session | null = null;

export const openSession = () => open;
/** Returns what to call when it closes. */
export function setOpenSession(session: Session): () => void {
  open = session;
  return () => {
    if (open === session) open = null;
  };
}
