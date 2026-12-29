/** The list behind My assets: read from the index, with changed projects read again. */
import { loadDocument } from "@rune/document";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { reportError } from "../engine/errors.ts";
import { getPlatform } from "../platform/index.ts";
import { indexOf, merge, type ProjectIndex } from "./catalogue.ts";
import { forgetOthers, recallAll, remember } from "./index-db.ts";
import { type Collection, collections, type Own, ownRecords } from "./mine.ts";

export interface Unreadable {
  id: string;
  name: string;
}

export function useCatalogue() {
  const [projects, setProjects] = useState<ReadonlyMap<string, ProjectIndex>>(new Map());
  const [own, setOwn] = useState<ReadonlyMap<string, Own>>(new Map());
  const [lists, setLists] = useState<Collection[]>([]);
  const [unreadable, setUnreadable] = useState<Unreadable[]>([]);
  const [ready, setReady] = useState(false);
  const turn = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++turn.current;
    const over = () => turn.current !== mine;
    const platform = getPlatform();
    try {
      const [summaries, kept, records, all] = await Promise.all([
        platform.projects.list(),
        recallAll("projects"),
        ownRecords(),
        collections(),
      ]);
      if (over()) return;
      setOwn(records);
      setLists(all);
      const now = new Map<string, ProjectIndex>();
      const old: { id: string; name: string; stamp: string }[] = [];
      for (const { id, name, updatedAt, copy } of summaries) {
        const stamp = `${updatedAt} ${copy ?? ""}`;
        const index = kept.get(id);
        if (index?.v === 1) now.set(id, index);
        if (index?.v !== 1 || index.stamp !== stamp) old.push({ id, name, stamp });
      }
      setProjects(new Map(now));
      const damaged: Unreadable[] = [];
      let shown = performance.now();
      for (const { id, name, stamp } of old) {
        const loaded = loadDocument(await platform.projects.get(id));
        if (over()) return;
        if (loaded.ok) {
          const { index, drawings } = await indexOf(loaded.doc, stamp);
          for (const [key, drawing] of drawings) await remember("drawings", key, drawing);
          await remember("projects", id, index);
          now.set(id, index);
        } else damaged.push({ id, name });
        // Not after each of hundreds: every one draws the list anew.
        if (performance.now() - shown > 400) {
          setProjects(new Map(now));
          shown = performance.now();
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (over()) return;
      setProjects(new Map(now));
      setUnreadable(damaged);
      setReady(true);
      void forgetOthers("projects", new Set(summaries.map((s) => s.id)));
    } catch (error) {
      reportError(error, "my assets");
      setReady(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
    return () => {
      turn.current++;
    };
  }, [refresh]);

  const entries = useMemo(() => merge(projects, own), [projects, own]);
  const names = useMemo(
    () =>
      [...projects]
        .map(([id, p]) => ({ id, name: p.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [projects],
  );
  return { entries, own, lists, projects: names, unreadable, ready, refresh };
}
