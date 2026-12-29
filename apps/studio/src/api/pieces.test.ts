// @vitest-environment node
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../platform/hash.ts";
import { createApi } from "./client.ts";
import { sendInPieces } from "./pieces.ts";

const FILM = new Uint8Array(25).map((_, i) => i);
const noWait = async () => {};

/** A server that takes pieces of 10 bytes and answers as `statuses` says, then with 200. */
function server(statuses: number[] = []) {
  const got = new Map<number, number[]>();
  const calls: string[] = [];
  let begun: unknown;
  const fetch = (async (input: Request) => {
    const path = new URL(input.url).pathname;
    calls.push(`${input.method} ${path}`);
    const answer = (body: unknown, status = 200) =>
      new Response(body === null ? null : JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    const upload = { id: "u1", part_bytes: 10, parts: 3, received: [], expires_at: "" };
    if (input.method === "POST") {
      begun = await input.json();
      return answer(upload, 201);
    }
    if (input.method === "DELETE") return answer(null, 204);
    const status = statuses.shift() ?? 200;
    if (status === 0) throw new TypeError("offline");
    if (status !== 200) return answer({ error: { code: "x", message: "x" } }, status);
    got.set(Number(path.split("/").at(-1)), [...new Uint8Array(await input.arrayBuffer())]);
    return answer(upload);
  }) as unknown as typeof globalThis.fetch;
  const api = createApi({ baseUrl: "http://rune.test/api", fetch });
  return { http: api.http, got, calls, begun: () => begun };
}

describe("a file in pieces", () => {
  it("arrives whole, with its size and hash named first", async () => {
    const s = server();
    const seen: number[] = [];
    const r = await sendInPieces(s.http, "o1", new Blob([FILM]), "film.mp4", {
      onProgress: (n) => seen.push(n),
    });
    expect(r).toEqual({ ok: true, data: "u1" });
    expect(s.begun()).toEqual({ name: "film.mp4", bytes: 25, sha256: await sha256Hex(FILM) });
    expect([0, 1, 2].flatMap((n) => s.got.get(n) ?? [])).toEqual([...FILM]);
    expect(seen.at(-1)).toBe(1);
  });

  it("sends only the piece again that was lost", async () => {
    const s = server([200, 0, 429, 200]);
    expect((await sendInPieces(s.http, "o1", new Blob([FILM]), "f", {}, noWait)).ok).toBe(true);
    const parts = s.calls.filter((c) => c.startsWith("PUT")).map((c) => c.at(-1));
    expect(parts).toEqual(["0", "1", "1", "1", "2"]);
  });

  it("does not insist when the server says no", async () => {
    const s = server([413]);
    expect((await sendInPieces(s.http, "o1", new Blob([FILM]), "f", {}, noWait)).ok).toBe(false);
    expect(s.calls.filter((c) => c.startsWith("PUT"))).toHaveLength(1);
  });

  it("takes back what arrived when the person stops", async () => {
    const s = server();
    const stop = new AbortController();
    const run = sendInPieces(s.http, "o1", new Blob([FILM]), "f", {
      signal: stop.signal,
      onProgress: () => stop.abort(),
    });
    await expect(run).rejects.toThrow();
    await new Promise((done) => setTimeout(done));
    expect(s.calls.at(-1)).toBe("DELETE /api/orgs/o1/uploads/u1");
  });
});
