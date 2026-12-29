/**
 * A large file in pieces: a dropped connection costs one piece, not the whole file. The server
 * checks the whole against its hash, then the upload is named where the file is wanted.
 */
import { sha256File } from "../platform/hash.ts";
import type { Http } from "./client.ts";
import type { ApiResult } from "./errors.ts";
import type { UploadOptions } from "./upload.ts";

const TRIES = 4;

export async function sendInPieces(
  { client, call }: Http,
  orgId: string,
  file: Blob,
  name: string,
  { onProgress, signal }: UploadOptions = {},
  wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<ApiResult<string>> {
  const sha256 = await sha256File(file, signal && { signal });
  const begun = await call(() =>
    client.POST("/orgs/{org_id}/uploads", {
      params: { path: { org_id: orgId } },
      body: { name, bytes: file.size, sha256 },
    }),
  );
  if (!begun.ok) return begun;
  const { id, parts, part_bytes } = begun.data;
  const path = { org_id: orgId, upload_id: id };
  try {
    for (let number = 0; number < parts; number++) {
      signal?.throwIfAborted();
      const piece = file.slice(number * part_bytes, (number + 1) * part_bytes);
      for (let attempt = 1; ; attempt++) {
        const sent = await call(() =>
          client.PUT("/orgs/{org_id}/uploads/{upload_id}/parts/{number}", {
            params: { path: { ...path, number } },
            headers: { "Content-Type": "application/octet-stream" },
            // The body is the piece itself, which the generated types cannot say.
            body: piece as unknown as string,
            bodySerializer: (body: unknown) => body as Blob,
            ...(signal && { signal }),
          }),
        );
        if (sent.ok) break;
        const { status, details } = sent.error;
        const again = status === 0 || status === 429 || status >= 500;
        if (!again || attempt === TRIES) return sent;
        // A busy server says when to come back.
        const after = (details as { retry_after?: number } | undefined)?.retry_after;
        await wait(after ? Math.min(60, after) * 1000 : 1000 * 2 ** (attempt - 1));
      }
      onProgress?.((number + 1) / parts);
    }
  } catch (error) {
    // Given up by the person: what already arrived is not kept waiting on the server.
    void call(() => client.DELETE("/orgs/{org_id}/uploads/{upload_id}", { params: { path } }));
    throw error;
  }
  return { ok: true, data: id };
}
