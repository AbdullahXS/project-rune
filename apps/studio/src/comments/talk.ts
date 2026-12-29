/** What colleagues say about the open project: read once, and again whenever the server says so. */
import { createStore } from "zustand/vanilla";
import { api } from "../api/client.ts";
import type { ApiResult } from "../api/errors.ts";
import { errorMessage } from "../api/messages.ts";
import type { components } from "../api/schema";
import type { EditorStore } from "../store/editor-store.ts";
import { live } from "../sync/live.ts";

export type Talk = components["schemas"]["ProjectTalk"];
export type ProjectComment = Talk["comments"][number];

export interface Thread {
  root: ProjectComment;
  answers: ProjectComment[];
}
/** Open threads on one element. */
export interface Pin {
  nodeId: string;
  threadId: string;
  count: number;
}

export interface TalkState {
  /** The project on the server; null while there is none, or nobody is signed in. */
  remoteId: string | null;
  talk: Talk | null;
  threads: Thread[];
  /** By page. */
  pins: ReadonlyMap<string, Pin[]>;
  problem: string | null;
  /** The thread that is open in the panel. */
  focus: string | null;
  /** Counts up each time somebody asks to write a new comment. */
  writing: number;
}

export const NO_PINS: Pin[] = [];
const NOTHING = { talk: null, threads: [], pins: new Map(), problem: null, focus: null };
export const talk = createStore<TalkState>(() => ({ remoteId: null, writing: 0, ...NOTHING }));

/** Oldest first, answers under what they answer. */
export function threadsOf(comments: readonly ProjectComment[]): Thread[] {
  return comments
    .filter((c) => !c.parent_id)
    .map((root) => ({ root, answers: comments.filter((c) => c.parent_id === root.id) }));
}

export function pinsOf(threads: readonly Thread[]): Map<string, Pin[]> {
  const pages = new Map<string, Pin[]>();
  for (const { root } of threads) {
    if (!root.page_id || !root.node_id || root.resolved_at) continue;
    const list = pages.get(root.page_id) ?? [];
    pages.set(root.page_id, list);
    const pin = list.find((p) => p.nodeId === root.node_id);
    if (pin) pin.count++;
    else list.push({ nodeId: root.node_id, threadId: root.id, count: 1 });
  }
  return pages;
}

let asked = 0;
async function read(remoteId: string): Promise<void> {
  const mine = ++asked;
  const r = await api.http.call(() =>
    api.http.client.GET("/projects/{project_id}/comments", {
      params: { path: { project_id: remoteId } },
    }),
  );
  // Only the newest answer counts, and only for the project that is open.
  if (mine !== asked || talk.getState().remoteId !== remoteId) return;
  // What was read before stays while the server cannot be reached.
  if (!r.ok) return talk.setState({ problem: errorMessage(r.error) });
  const threads = threadsOf(r.data.comments);
  talk.setState({ talk: r.data, threads, pins: pinsOf(threads), problem: null });
}

export async function readAgain(): Promise<void> {
  const { remoteId } = talk.getState();
  if (remoteId) await read(remoteId);
}

/** Without the stream a timer stands in. */
const WITHOUT_STREAM_MS = 30_000;

/** Listens for as long as the project is open. */
export function watchTalk(remoteId: string): () => void {
  const { focus } = talk.getState();
  talk.setState({ remoteId, ...NOTHING, focus });
  void read(remoteId);
  const stop = live.subscribe((e) => {
    if (e.topic === "resync" || (e.topic === "comments" && e.object_id === remoteId))
      void read(remoteId);
  });
  const timer = setInterval(() => !live.isLive() && void read(remoteId), WITHOUT_STREAM_MS);
  return () => {
    stop();
    clearInterval(timer);
    talk.setState({ remoteId: null, ...NOTHING });
  };
}

/** Sends something, then reads the talk again. Resolves to what went wrong. */
async function send(
  call: (project_id: string) => Promise<ApiResult<ProjectComment | undefined>>,
): Promise<{ problem: string | null; comment?: ProjectComment | undefined }> {
  const { remoteId } = talk.getState();
  if (!remoteId) return { problem: "This project is not shared." };
  const r = await call(remoteId);
  await read(remoteId);
  return r.ok ? { problem: null, comment: r.data } : { problem: errorMessage(r.error) };
}

const at = (project_id: string, comment_id: string) => ({ path: { project_id, comment_id } });

export const say = (body: {
  body: string;
  mentions: string[];
  parent_id?: string | null;
  page_id?: string | null;
  node_id?: string | null;
}) =>
  send((project_id) =>
    api.http.call(() =>
      api.http.client.POST("/projects/{project_id}/comments", {
        params: { path: { project_id } },
        body,
      }),
    ),
  );

export const reword = (id: string, body: string, mentions: string[]) =>
  send((project_id) =>
    api.http.call(() =>
      api.http.client.PATCH("/projects/{project_id}/comments/{comment_id}", {
        params: at(project_id, id),
        body: { body, mentions },
      }),
    ),
  );

export const settle = (id: string, done: boolean) =>
  send((project_id) =>
    api.http.call(() =>
      done
        ? api.http.client.POST("/projects/{project_id}/comments/{comment_id}/resolve", {
            params: at(project_id, id),
          })
        : api.http.client.POST("/projects/{project_id}/comments/{comment_id}/reopen", {
            params: at(project_id, id),
          }),
    ),
  );

export const takeBack = (id: string) =>
  send((project_id) =>
    api.http.call(() =>
      api.http.client.DELETE("/projects/{project_id}/comments/{comment_id}", {
        params: at(project_id, id),
      }),
    ),
  );

/** Opens the panel at one thread. */
export function showThread(store: EditorStore, id: string): void {
  talk.setState({ focus: id });
  store.getState().openPanel("comments");
}

/** Opens the panel with the caret in the field: about the selection, else about the page. */
export function writeComment(store: EditorStore): void {
  talk.setState((s) => ({ focus: null, writing: s.writing + 1 }));
  store.getState().openPanel("comments");
}
