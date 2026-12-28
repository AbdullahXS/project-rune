/**
 * In a browser the key lives in this closure and nowhere else, so it is gone when the tab closes.
 * Requests go straight to the service: Rune's own server never sees the key or the question, and
 * nobody can use it to reach addresses only the server can.
 */
import { AiProblem, Unreached } from "./problem.ts";
import {
  type Call,
  type Connection,
  cleanBase,
  cleanKey,
  LONGEST_ANSWER,
  type Transport,
  textOf,
} from "./transport.ts";

const PATHS: Record<Connection["provider"], Record<Call, string>> = {
  anthropic: { models: "/models?limit=100", message: "/messages" },
  compatible: { models: "/models", message: "/chat/completions" },
};

const LONGEST_ERROR = 16 << 10;

export function webTransport(send: typeof fetch = (...a) => fetch(...a)): Transport {
  let key = "";
  let connection: Connection | null = null;
  return {
    keeps: "tab",
    connection: async () => connection,
    async connect(provider, base, given) {
      const clean = cleanKey(given);
      connection = { provider, base: cleanBase(provider, base), hasKey: clean !== "" };
      key = clean;
      return connection;
    },
    async forget() {
      key = "";
      connection = null;
    },
    async send(call, body, take, signal) {
      if (!connection) throw new AiProblem("Online AI is not set up.");
      const { provider, base } = connection;
      const used = key;
      let response: Response;
      try {
        response = await send(base + PATHS[provider][call], {
          method: call === "models" ? "GET" : "POST",
          headers: {
            "content-type": "application/json",
            ...(used && { authorization: `Bearer ${used}` }),
            ...(provider === "anthropic" && {
              "anthropic-version": "2026-10-21",
              "anthropic-dangerous-direct-browser-access": "true",
            }),
          },
          ...(call === "message" && { body }),
          signal,
          // A redirect could lead the question elsewhere.
          redirect: "error",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          cache: "no-store",
        });
      } catch (error) {
        if (signal.aborted) throw error;
        throw new Unreached(
          "Could not reach the AI service. It may be offline, or it may not allow requests from a browser.",
        );
      }
      const reader = response.body?.getReader();
      const said: Uint8Array[] = [];
      const most = response.ok ? LONGEST_ANSWER : LONGEST_ERROR;
      let size = 0;
      try {
        while (reader) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > most) {
            if (response.ok) throw new AiProblem("The answer was too long.");
            break;
          }
          if (response.ok) take(value);
          else said.push(value);
        }
      } catch (error) {
        if (signal.aborted || error instanceof AiProblem) throw error;
        throw new AiProblem("The connection to the AI service was lost.");
      } finally {
        void reader?.cancel().catch(() => {});
      }
      if (response.ok) return { status: response.status, error: null };
      const text = textOf(said);
      return { status: response.status, error: used ? text.replaceAll(used, "…") : text };
    },
  };
}
