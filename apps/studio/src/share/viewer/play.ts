/**
 * Where the player gets a film from. It cannot send a passcode or our sign-in with its requests, so
 * the page asks for a ticket: an address for this one film that works for a short time. The ticket
 * goes on while the page is open, and after a long sleep there is a new one.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export interface Ticket {
  ticket: string;
  seconds: number;
}

export interface PlaySource {
  /** Null when the film may not be watched (any more). `current` goes on when it is still good. */
  ask: (filmId: string, current: string | null) => Promise<Ticket | null>;
  address: (ticket: string) => string;
}

/** Renewed well before the end, so that one lost request does no harm. */
export const renewAfter = (t: Ticket) => (t.seconds * 1000) / 3;

const PATIENCE = 8000;
/** A film that has to be loaded whole takes its size in memory and all of its time before it starts. */
export const MOST_AT_ONCE = 100 * 1024 * 1024;

/**
 * Whether the player may take a film from this address. Always from our own; from another one (the
 * Windows app and its server) it is up to the content policy, so a player without a picture tries.
 */
export function playsDirectly(url: string, here: string): Promise<boolean> {
  if (new URL(url, here).origin === new URL(here).origin) return Promise.resolve(true);
  return new Promise((done) => {
    const probe = document.createElement("video");
    const end = (plays: boolean) => {
      clearTimeout(late);
      probe.onloadedmetadata = probe.onerror = null;
      probe.removeAttribute("src");
      probe.load();
      done(plays);
    };
    const late = setTimeout(() => end(false), PATIENCE);
    probe.preload = "metadata";
    probe.muted = true;
    probe.onloadedmetadata = () => end(true);
    probe.onerror = () => end(false);
    probe.src = url;
  });
}

/** The whole film, or why not. It is not even begun when it is too large. */
async function whole(url: string): Promise<{ url: string } | "large" | null> {
  const control = new AbortController();
  const r = await fetch(url, {
    referrerPolicy: "no-referrer",
    credentials: "omit",
    signal: control.signal,
  });
  if (!r.ok) return null;
  if (Number(r.headers.get("content-length")) > MOST_AT_ONCE) {
    control.abort();
    return "large";
  }
  return { url: URL.createObjectURL(await r.blob()) };
}

interface Found {
  film: string;
  url: string | null;
  /** It could be played, but not here. */
  tooLarge?: boolean;
}

export function usePlayAddress(filmId: string | undefined, source: PlaySource) {
  const [state, setState] = useState<Found | null>(null);
  const ticket = useRef<{ film: string; got: Ticket; at: number } | null>(null);
  const run = useRef(0);

  const ask = useCallback(
    async (fresh = false) => {
      if (!filmId) return;
      const mine = ++run.current;
      const old = ticket.current?.film === filmId ? ticket.current.got.ticket : null;
      const got = await source.ask(filmId, fresh ? null : old).catch(() => null);
      if (mine !== run.current) return;
      if (!got) {
        // Without an answer the player goes on with what it has; only the first one is a problem.
        if (!old || fresh) setState({ film: filmId, url: null });
        return;
      }
      ticket.current = { film: filmId, got, at: Date.now() };
      if (got.ticket === old) return;
      const url = source.address(got.ticket);
      const direct = await playsDirectly(url, window.location.href);
      if (mine !== run.current) return;
      if (direct) return setState({ film: filmId, url });
      const file = await whole(url).catch(() => null);
      if (mine !== run.current) {
        if (file && file !== "large") URL.revokeObjectURL(file.url);
        return;
      }
      if (file === "large") return setState({ film: filmId, url: null, tooLarge: true });
      setState({ film: filmId, url: file?.url ?? null });
    },
    [filmId, source],
  );

  useEffect(() => {
    if (!filmId) return;
    void ask();
    const again = () => {
      const t = ticket.current;
      if (document.hidden || !t || Date.now() - t.at < renewAfter(t.got)) return;
      void ask();
    };
    const timer = setInterval(again, 30_000);
    document.addEventListener("visibilitychange", again);
    return () => {
      run.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [filmId, ask]);

  const url = state?.url;
  useEffect(
    () => () => {
      if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
    },
    [url],
  );
  /** The player could not go on: a new ticket, whatever is left of the old one. */
  const renew = useCallback(() => void ask(true), [ask]);
  return { found: state?.film === filmId ? state : null, renew };
}
