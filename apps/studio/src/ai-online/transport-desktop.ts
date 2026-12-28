/** In the Windows app the Rust side keeps the key and sends the requests (src-tauri/src/ai.rs). */
import { Channel, invoke } from "@tauri-apps/api/core";
import { AiProblem, stopped, Unreached } from "./problem.ts";
import type { Connection, Reply, Transport } from "./transport.ts";

/** The Rust side answers with a sentence for the person. */
const ask = <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  invoke<T>(command, args).catch((error: unknown) => {
    const words = typeof error === "string" ? error : "Something went wrong.";
    throw words.startsWith("Could not reach") ? new Unreached(words) : new AiProblem(words);
  });

export function desktopTransport(): Transport {
  return {
    keeps: "windows",
    connection: () => ask<Connection | null>("ai_connection"),
    connect: (provider, base, key) =>
      ask<Connection>("ai_connect", { provider, base, key: key || null }),
    forget: () => ask<void>("ai_forget"),
    async send(call, body, take, signal) {
      if (signal.aborted) throw stopped();
      // Random, because a reloaded window starts counting again while the Rust side does not.
      const id = crypto.getRandomValues(new Uint32Array(1))[0] as number;
      let seen = 0;
      let expected = Number.POSITIVE_INFINITY;
      let whole = () => {};
      let broken = (_: unknown) => {};
      const arrived = new Promise<void>((resolve) => {
        whole = resolve;
      });
      const failed = new Promise<never>((_, reject) => {
        broken = reject;
      });
      failed.catch(() => {});
      const answer = new Channel<ArrayBuffer>((bytes) => {
        if (signal.aborted) return;
        try {
          take(new Uint8Array(bytes));
        } catch (error) {
          broken(error);
        }
        if (++seen >= expected) whole();
      });
      const stop = () => {
        void invoke("ai_stop", { id }).catch(() => {});
        broken(stopped());
      };
      signal.addEventListener("abort", stop, { once: true });
      try {
        const reply = await Promise.race([
          ask<Reply & { pieces: number }>("ai_send", { id, call, body, answer }),
          failed,
        ]);
        // The last pieces may arrive after the reply.
        expected = reply.pieces;
        if (seen >= expected) whole();
        await Promise.race([arrived, failed]);
        return { status: reply.status, error: reply.error };
      } catch (error) {
        throw signal.aborted ? stopped() : error;
      } finally {
        signal.removeEventListener("abort", stop);
      }
    },
  };
}
