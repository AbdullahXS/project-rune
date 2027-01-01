import { createDocument, sequentialIds } from "@rune/document";
import { afterEach, describe, expect, it } from "vitest";
import { notificationTarget } from "../business/shell/Notifications.tsx";
import { createEditorStore } from "../store/editor-store.ts";
import { arrive, arriveAt } from "./arrival.ts";
import { pathOf } from "./links.ts";
import { complete, namedIn, suggest, typedName } from "./mentions.ts";
import { placeName, placeNow } from "./place.ts";
import { type ProjectComment, pinsOf, talk, threadsOf } from "./talk.ts";

const people = [
  { user_id: "a", name: "Ann" },
  { user_id: "l", name: "Ann Lee" },
  { user_id: "b", name: "Bo" },
];
const said = (id: string, more: Partial<ProjectComment> = {}): ProjectComment => ({
  id,
  project_id: "p",
  parent_id: null,
  page_id: null,
  node_id: null,
  body: id,
  mentions: [],
  author_id: "a",
  author_name: "Ann",
  resolved_at: null,
  edited_at: null,
  deleted_at: null,
  created_at: "2026-12-29T10:00:00Z",
  ...more,
});

describe("naming a colleague", () => {
  it("calls the one whose whole name was written", () => {
    expect(namedIn("@Ann Lee, look", people)).toEqual(["l"]);
    expect(namedIn("@Ann Lee and @Ann", people)).toEqual(["a", "l"]);
    expect(namedIn("mail to ann@example.com", people)).toEqual([]);
    expect(namedIn("@Bo", [...people, { user_id: "b2", name: "Bo" }])).toEqual(["b", "b2"]);
  });
  it("offers names by any part of them, and puts the chosen one in", () => {
    expect(suggest(typedName("so @le"), people).map((p) => p.user_id)).toEqual(["l"]);
    expect(suggest(typedName("a@b"), people)).toEqual([]);
    expect(suggest(typedName("@"), people)).toHaveLength(3);
    expect(complete("see @b now", 6, "Bo")).toEqual({ body: "see @Bo  now", at: 8 });
  });
});

describe("threads", () => {
  it("marks each element once, and nothing that is done", () => {
    const at = { page_id: "p1", node_id: "n1" };
    const threads = threadsOf([
      said("1", at),
      said("2", { parent_id: "1" }),
      said("3", at),
      said("4", { ...at, node_id: "n2", resolved_at: "2026-12-29T11:00:00Z" }),
      said("5", { page_id: "p1" }),
    ]);
    expect(threads.map((t) => [t.root.id, t.answers.map((a) => a.id)])).toEqual([
      ["1", ["2"]],
      ["3", []],
      ["4", []],
      ["5", []],
    ]);
    expect([...pinsOf(threads)]).toEqual([["p1", [{ nodeId: "n1", threadId: "1", count: 2 }]]]);
  });
});

describe("where a comment belongs, and going there", () => {
  afterEach(() => talk.setState({ focus: null }));
  const doc = createDocument({ name: "T", ids: sequentialIds() });
  const [first] = doc.pageOrder;
  const root = doc.pages[first as string]?.rootId as string;

  it("is about the selection, else the page", () => {
    const store = createEditorStore({ doc, save: async () => {} });
    expect(placeNow(store.getState())).toEqual({ page_id: first, node_id: null });
    store.getState().select(root);
    expect(placeNow(store.getState()).node_id).toBeNull();
    expect(placeName(doc, { page_id: first as string, node_id: "gone" })).toContain("deleted");
  });
  it("opens the thread a link leads to, and only in that project", () => {
    const store = createEditorStore({ doc, save: async () => {} });
    const to = { page_id: first as string, node_id: null, threadId: "t1" };
    arriveAt({ ...to, projectId: "another" });
    arrive(store);
    expect(store.getState().panel).toBeNull();
    arriveAt({ ...to, projectId: doc.id });
    arrive(store);
    expect([store.getState().panel, talk.getState().focus]).toEqual(["comments", "t1"]);
    // Once.
    store.getState().openPanel(null);
    arrive(store);
    expect(store.getState().panel).toBeNull();
  });
  it("has an address of its own", () => {
    expect(pathOf({ org: "o", comment: "c" })).toBe("#/b/o/comment/c");
    expect(pathOf({ org: "o", project: "p", page: "a b" })).toBe("#/b/o/open/p?page=a%20b");
    const notice = { org_id: "o", object_type: "comment", object_id: "c" };
    expect(notificationTarget(notice as Parameters<typeof notificationTarget>[0])).toEqual([
      "o",
      "comment",
      "c",
    ]);
    const left = { org_id: "o", kind: "member.links_open", object_type: "user", object_id: "u" };
    expect(notificationTarget(left as Parameters<typeof notificationTarget>[0])).toEqual([
      "o",
      "team",
    ]);
  });
});
