/**
 * Links whose client sees nothing yet, because the review is from before Rune drew a view of its
 * own for clients. They are prepared one after another, by themselves as soon as somebody who may
 * edit opens the organisation, and again when asked.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { Org } from "../../../api/endpoints.ts";
import type { Review } from "../../../api/production.ts";
import { keys, production, unwrap } from "../../query.ts";
import { isStaff } from "../../work.ts";

interface Work {
  /** The review being drawn, or null. */
  now: string | null;
  problems: ReadonlyMap<string, string>;
}
const IDLE: Work = { now: null, problems: new Map() };
let work = IDLE;
const watchers = new Set<() => void>();
const set = (next: Partial<Work>) => {
  work = { ...work, ...next };
  for (const watcher of watchers) watcher();
};
const watch = (watcher: () => void) => {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
};

async function prepareAll(orgId: string, reviews: readonly Review[], signal: AbortSignal) {
  if (work.now) return;
  const { makeMissingView } = await import("./prepare.ts");
  for (const review of reviews) {
    if (signal.aborted) break;
    const problems = new Map(work.problems);
    problems.delete(review.id);
    set({ now: review.id, problems });
    const made = await makeMissingView({ orgId, review, signal });
    if ("problem" in made && !signal.aborted)
      set({ problems: new Map(work.problems).set(review.id, made.problem) });
  }
  set({ now: null });
}

export function useWaiting(org: Org | undefined, { auto = false } = {}) {
  const client = useQueryClient();
  const staff = Boolean(org && isStaff(org));
  const id = org?.id ?? "";
  const query = useQuery({
    queryKey: keys.of(id, "reviews", "waiting"),
    queryFn: () => unwrap(production.reviews.waiting(id)),
    enabled: staff,
  });
  const { now, problems } = useSyncExternalStore(watch, () => work);
  const reviews = query.data ?? [];
  const latest = useRef(reviews);
  latest.current = reviews;
  const stop = useRef<AbortController | null>(null);
  const prepare = useCallback(async () => {
    stop.current?.abort();
    stop.current = new AbortController();
    await prepareAll(id, latest.current, stop.current.signal);
    await client.invalidateQueries({ queryKey: keys.org(id) });
  }, [id, client]);

  // Once for what is there; what fails then waits for somebody to ask.
  const tried = useRef(new Set<string>());
  const fresh = reviews.filter((r) => !tried.current.has(r.id)).length;
  useEffect(() => {
    if (!auto || fresh === 0) return;
    const later = setTimeout(() => {
      for (const r of latest.current) tried.current.add(r.id);
      void prepare();
    }, 2000);
    return () => clearTimeout(later);
  }, [auto, fresh, prepare]);
  useEffect(() => () => stop.current?.abort(), []);

  return { reviews, now, problems, prepare };
}
