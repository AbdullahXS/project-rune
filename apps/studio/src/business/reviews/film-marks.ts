/**
 * What clients and the team said about a film, on the ruler of the film in the Studio. Only open
 * comments of the newest round: a mark is something still to do. Nothing is asked of the server
 * unless the person is signed in and the project is in an organisation.
 */
import { createStore } from "zustand/vanilla";
import { api } from "../../api/client.ts";
import type { EntryMarks, TimelineMark } from "../../entries/types.ts";
import { getPlatform } from "../../platform/index.ts";
import { momentText } from "../../share/viewer/moments.ts";
import { production } from "../query.ts";

const EVERY = 60_000;
export const COMMENT_PANEL = "film-comment";

export interface FilmComment {
  id: string;
  orgId: string;
  reviewId: string;
  round: number;
  author: string;
  body: string;
  when: string;
  start_ms: number;
  end_ms: number | null;
}

/** The comments whose window is open, and a way to have the marks read again. */
export const filmComment = createStore<{ comments: FilmComment[]; changed: number }>(() => ({
  comments: [],
  changed: 0,
}));

const SAME_MOMENT = 100;

/** Marks at one moment would lie on top of each other: they are one mark for all of them. */
export function marksOf(
  comments: readonly FilmComment[],
  open: (comments: FilmComment[]) => void,
): TimelineMark[] {
  const groups: [FilmComment, ...FilmComment[]][] = [];
  for (const c of comments.toSorted((a, b) => a.start_ms - b.start_ms)) {
    const last = groups.at(-1);
    if (last && c.start_ms - last[0].start_ms < SAME_MOMENT) last.push(c);
    else groups.push([c]);
  }
  return groups.map((group) => {
    const [first] = group;
    const end = Math.max(...group.map((c) => c.end_ms ?? 0));
    return {
      id: first.id,
      start: first.start_ms / 1000,
      ...(end > first.start_ms && { end: end / 1000 }),
      label:
        group.length === 1
          ? `${first.author} at ${momentText(first)}: ${first.body}`
          : `${group.length} comments at ${momentText({ ...first, end_ms: null })}`,
      open: () => open(group),
    };
  });
}

/** Open comments on this film in the newest round. `orgs` remembers whose project it is. */
export async function openComments(
  remoteId: string,
  compositionId: string,
  orgs: Map<string, string | null> = new Map(),
): Promise<FilmComment[]> {
  let orgId = orgs.get(remoteId);
  if (orgId === undefined) {
    const remote = await api.projects.get(remoteId);
    if (!remote.ok) return [];
    orgId = remote.data.org_id ?? null;
    orgs.set(remoteId, orgId);
  }
  if (!orgId) return [];
  const reviews = await production.reviews.list(orgId, { project_id: remoteId });
  if (!reviews.ok) return [];
  const newest = reviews.data.items
    .filter((r) => r.status !== "cancelled" && r.status !== "superseded")
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (!newest) return [];
  const comments = await production.reviews.comments(orgId, newest.id);
  if (!comments.ok) return [];
  return comments.data.flatMap((c) =>
    c.start_ms === null ||
    c.composition_id !== compositionId ||
    c.parent_id ||
    c.resolved ||
    c.deleted
      ? []
      : [
          {
            id: c.id,
            orgId: orgId as string,
            reviewId: newest.id,
            round: newest.round,
            author: c.author_name,
            body: c.body,
            when: c.created_at,
            start_ms: c.start_ms,
            end_ms: c.end_ms,
          },
        ],
  );
}

export const commentMarks: EntryMarks = {
  id: "review-comments",
  watch({ store, compositionId }, show) {
    const orgs = new Map<string, string | null>();
    let live = true;
    let said = "";
    const read = async () => {
      if (!live || document.hidden || !api.isSignedIn()) return;
      const summary = await getPlatform().projects.getSummary(store.getState().doc.id);
      const found = summary?.cloud
        ? await openComments(summary.cloud.remoteId, compositionId, orgs)
        : [];
      const now = JSON.stringify(found);
      if (!live || now === said) return;
      said = now;
      show(
        marksOf(found, (comments) => {
          filmComment.setState({ comments });
          store.getState().openPanel(COMMENT_PANEL);
        }),
      );
    };
    const again = () => void read().catch(() => {});
    again();
    const timer = setInterval(again, EVERY);
    const stops = [
      filmComment.subscribe((s, before) => s.changed !== before.changed && again()),
      api.session.subscribe(again),
    ];
    document.addEventListener("visibilitychange", again);
    return () => {
      live = false;
      clearInterval(timer);
      for (const stop of stops) stop();
      document.removeEventListener("visibilitychange", again);
    };
  },
};
