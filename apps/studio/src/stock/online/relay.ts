/**
 * Sources that a page may not read by itself are asked by the server the person is signed in to.
 * The address goes in the body: what somebody looks for belongs in no log.
 */
import { api } from "../../api/client.ts";
import { OnlineError } from "./net.ts";
import { type SourceId, setPassedOn } from "./sources.ts";

type Passing = "nasa" | "cleveland" | "ambientcg" | "polyhaven";

/** Asks what the server passes on. Without a server, or with an old one, nothing. */
export async function readPassedOn(): Promise<void> {
  if (!api.isSignedIn()) return setPassedOn([]);
  const got = await api.http.call(() => api.http.client.GET("/relay"));
  setPassedOn(got.ok ? got.data.sources : []);
}

export async function throughServer(
  source: SourceId,
  url: string,
  kind: "json" | "file",
  signal: AbortSignal,
): Promise<Response> {
  if (!api.isSignedIn()) throw new OnlineError("Sign in to use this source.", "host");
  const got = await api.http.call(() =>
    api.http.client.POST("/relay", {
      body: { source: source as Passing, url, kind },
      parseAs: "stream",
      signal,
    }),
  );
  signal.throwIfAborted();
  if (!got.ok) throw new OnlineError(got.error.message);
  return new Response(got.data as unknown as ReadableStream<Uint8Array<ArrayBuffer>>);
}
