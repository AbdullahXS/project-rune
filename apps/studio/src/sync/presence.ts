/** Who else has this cloud project open. Says "I am here" for this tab while it is. */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "../api/client.ts";
import type { components } from "../api/schema";
import { live } from "./live.ts";

export type Person = components["schemas"]["Person"];

const tabId = () => crypto.randomUUID().replaceAll("-", "");
/** What others have selected, by the page it is on: the canvas draws it. */
export interface Theirs {
  id: string;
  name: string;
  /** One of a few colours, always the same for one person. */
  hue: number;
}
const HUES = 6;
const NOBODY: Theirs[] = [];
let shown: readonly Person[] = [];
const watchers = new Set<() => void>();
const byPage = new Map<string, Theirs[]>();
function show(people: readonly Person[]) {
  shown = people;
  byPage.clear();
  for (const w of watchers) w();
}
function theirsOn(pageId: string): Theirs[] {
  let list = byPage.get(pageId);
  if (!list) {
    list = shown.flatMap((p) => {
      const hue = [...p.user_id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) % HUES;
      const ids = p.pages.find((x) => x.page_id === pageId)?.selected ?? [];
      return ids.map((id) => ({ id, name: p.name, hue }));
    });
    byPage.set(pageId, list.length > 0 ? list : NOBODY);
  }
  return byPage.get(pageId) as Theirs[];
}
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};
export const useTheirSelection = (pageId: string) =>
  useSyncExternalStore(watch, () => theirsOn(pageId));

/** As many as others are told about. */
const MOST_SELECTED = 50;
/** Picking one thing after another is told once. */
const PICKING_MS = 250;

/** Without the stream there is no beat to answer, so a timer stands in. */
const WITHOUT_STREAM_MS = 8000;

export const useLive = () => useSyncExternalStore(live.watch, live.isLive);

/** Everyone else on the project; null while there is nobody to tell (local project, signed out). */
export function usePresence(
  remoteId: string | null,
  pageId: string,
  selected: readonly string[],
): Person[] {
  const [people, setPeople] = useState<Person[]>([]);
  const page = useRef(pageId);
  const picked = useRef(selected);
  const announce = useRef<() => void>(() => {});

  useEffect(() => {
    if (!remoteId) return;
    const tab = tabId();
    const params = { path: { project_id: remoteId } };
    let gone = false;
    let asked = 0;
    const here = async () => {
      const mine = ++asked;
      const r = await api.http.call(() =>
        api.http.client.PUT("/projects/{project_id}/presence", {
          params,
          body: {
            tab_id: tab,
            page_id: page.current,
            selected: picked.current.slice(0, MOST_SELECTED),
          },
        }),
      );
      // Only the newest answer counts. Unreachable: claim nothing rather than something old.
      if (!gone && mine === asked) setPeople(r.ok ? r.data.people : []);
    };
    const leave = () =>
      void api.http.call(() =>
        api.http.client.DELETE("/projects/{project_id}/presence/{tab_id}", {
          params: { path: { project_id: remoteId, tab_id: tab } },
          keepalive: true,
        }),
      );
    announce.current = () => void here();
    void here();
    const unsubscribe = live.subscribe((e) => {
      if (
        e.topic === "beat" ||
        e.topic === "resync" ||
        (e.topic === "presence" && e.object_id === remoteId)
      )
        void here();
    });
    const timer = setInterval(() => !live.isLive() && void here(), WITHOUT_STREAM_MS);
    const back = () => void here();
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", back);
    return () => {
      gone = true;
      announce.current = () => {};
      unsubscribe();
      clearInterval(timer);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", back);
      setPeople([]);
      leave();
    };
  }, [remoteId]);

  useEffect(() => {
    if (page.current === pageId) return;
    page.current = pageId;
    announce.current();
  }, [pageId]);

  useEffect(() => {
    if (picked.current === selected) return;
    picked.current = selected;
    const timer = setTimeout(() => announce.current(), PICKING_MS);
    return () => clearTimeout(timer);
  }, [selected]);

  useEffect(() => {
    show(people);
    return () => show([]);
  }, [people]);

  return people;
}

/** Names of those who could be changing this very page. */
export const alsoOn = (people: Person[], pageId: string): string[] =>
  people.filter((p) => p.pages.some((x) => x.page_id === pageId && x.can_edit)).map((p) => p.name);

export const listNames = (names: string[]): string =>
  names.length < 3
    ? names.join(" and ")
    : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
