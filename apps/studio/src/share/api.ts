/**
 * The public share endpoints. No cookies, no account, no referrer, and nothing from the signed-in
 * app is imported, so the portal stays its own small bundle.
 */
import type { components } from "../api/schema";

type S = components["schemas"];
export type Shared = S["SharedOut"];
export type SharedItem = S["SharedItem"];
export type SharedEarlier = S["EarlierOut"];
export type SharedComment = S["SharedCommentOut"];

export type Failure = { ok: false; status: number; code: string };
export type Result<T> = { ok: true; data: T } | Failure;

export const MESSAGES: Record<string, string> = {
  network: "We couldn't reach the server. Check your connection and try again.",
  not_found: "This link doesn't work. It may have expired or been withdrawn.",
  passcode_required: "Enter the passcode you were given.",
  wrong_passcode: "That passcode is not correct.",
  passcode_locked: "Too many wrong passcodes. Wait 15 minutes, then try again.",
  forbidden: "This link doesn't allow that.",
  rate_limited: "Too many requests. Wait a minute, then try again.",
  identity_required: "Tell us your name and email address.",
  review_closed: "This review is closed, so it can't be changed.",
  client_view_missing:
    "This design is being prepared for you again. Nothing is lost: your link, comments and approvals stay. The sender has been told.",
  archive_not_ready: "The download is still being packed. Try again in a moment.",
  validation_error: "Check what you typed and try again.",
};

export const message = (failure: { code: string }) =>
  MESSAGES[failure.code] ?? "Something went wrong. Please try again.";

export function createShareApi(base: string, token: string, get: typeof fetch = fetch) {
  let passcode = "";
  // A replaced delivery: whether this visitor moved on to the newest version.
  let latest = false;
  const version = (path: string) => (latest ? `${path}?latest=true` : path);
  const root = `${base}/share/${encodeURIComponent(token)}`;

  const inRound = (reviewId: string) => (reviewId ? `/rounds/${reviewId}` : "");

  async function request<T>(
    path: string,
    body?: unknown,
    as: "json" | "blob" = "json",
  ): Promise<Result<T>> {
    let res: Response;
    try {
      res = await get(`${root}${path}`, {
        method: body === undefined ? "GET" : "POST",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        headers: {
          ...(passcode && { "X-Share-Passcode": passcode }),
          ...(body !== undefined && { "Content-Type": "application/json" }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    } catch {
      return { ok: false, status: 0, code: "network" };
    }
    if (!res.ok) {
      const error = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
      return { ok: false, status: res.status, code: error?.error?.code ?? "server" };
    }
    return { ok: true, data: (await (as === "blob" ? res.blob() : res.json())) as T };
  }

  return {
    setPasscode: (value: string) => {
      passcode = value;
    },
    openLatest: () => {
      latest = true;
    },
    describe: () => request<Shared>(version("")),
    /** The design of this round, or of an earlier one: drawn pages, never the project. */
    pages: (round = "") => request<S["SharedPages"]>(`${inRound(round)}/pages`),
    pageFile: (name: string, round = "") =>
      request<Blob>(`${inRound(round)}/files/${name}`, undefined, "blob"),
    /** For the player, which can send neither the passcode nor anything else. */
    film: (id: string, ticket: string | null) =>
      request<S["TicketOut"]>(`/films/${id}/ticket`, { ticket }),
    playAddress: (ticket: string) => `${base}/play/${ticket}`,
    /** The recipient's own comments of earlier rounds, and what changed since. */
    earlier: () => request<S["EarlierOut"]>("/earlier"),
    comments: () => request<SharedComment[]>("/comments"),
    comment: (body: S["SharedCommentIn"]) => request<SharedComment>("/comments", body),
    decide: (body: S["SharedDecisionIn"]) => request<S["SharedDecisionOut"]>("/decision", body),
    item: (id: string) => request<Blob>(version(`/items/${id}/download`), undefined, "blob"),
    preview: (id: string) => request<Blob>(version(`/items/${id}/preview`), undefined, "blob"),
    archive: () => request<Blob>(version("/archive"), undefined, "blob"),
    receipt: (who: S["Identity"]) => request<S["ReceiptOut"]>(version("/receipt"), who),
  };
}

export type ShareApi = ReturnType<typeof createShareApi>;
