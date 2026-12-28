/** Who else has this cloud project open. Says "I am here" for this tab while it is. */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "../api/client.ts";
import type { components } from "../api/schema";
import { live } from "./live.ts";

export type Person = components["schemas"]["Person"];

const tabId = () => crypto.randomUUID().replaceAll("-", "");
/** Without the stream there is no beat to answer, so a timer stands in. */
const WITHOUT_STREAM_MS = 8000;

export const useLive = () => useSyncExternalStore(live.watch, live.isLive);

/** Everyone else on the project; null while there is nobody to tell (local project, signed out). */
export function usePresence(remoteId: string | null, pageId: string): Person[] {
  const [people, setPeople] = useState<Person[]>([]);
  const page = useRef(pageId);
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
          body: { tab_id: tab, page_id: page.current },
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

  return people;
}

/** Names of those who could be changing this very page. */
export const alsoOn = (people: Person[], pageId: string): string[] =>
  people.filter((p) => p.pages.some((x) => x.page_id === pageId && x.can_edit)).map((p) => p.name);

export const listNames = (names: string[]): string =>
  names.length < 3
    ? names.join(" and ")
    : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
