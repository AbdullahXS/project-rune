/** Where the key is kept and the one place that sends anything. */
import { isTauri } from "@tauri-apps/api/core";
import { AiProblem } from "./problem.ts";
import type { ProviderId } from "./settings.ts";

export const ANTHROPIC = "https://api.anthropic.com/v1";
export const OPENAI = "https://api.openai.com/v1";
export const OLLAMA = "http://localhost:11434/v1";

export interface Connection {
  provider: ProviderId;
  base: string;
  hasKey: boolean;
}
export type Call = "models" | "message";
export interface Reply {
  status: number;
  /** What the service said instead of answering, without the key. */
  error: string | null;
}

export interface Transport {
  /** "windows": in its Credential Manager. "tab": only until this tab closes. */
  keeps: "windows" | "tab";
  connection(): Promise<Connection | null>;
  /** Replaces the earlier connection. A key belongs to the address it was given with. */
  connect(provider: ProviderId, base: string, key: string): Promise<Connection>;
  forget(): Promise<void>;
  /** One request, never repeated. Rejects with an AbortError when stopped. */
  send(
    call: Call,
    body: string,
    take: (bytes: Uint8Array) => void,
    signal: AbortSignal,
  ): Promise<Reply>;
}

/** The text of what arrived in pieces, which may cut a letter in two. */
export function textOf(pieces: readonly Uint8Array[]): string {
  const decoder = new TextDecoder();
  return pieces.map((p) => decoder.decode(p, { stream: true })).join("") + decoder.decode();
}

/** The longest answer read, in bytes. */
export const LONGEST_ANSWER = 4 << 20;

const HERE = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/;

/** Encrypted, unless it never leaves this computer. */
export function cleanBase(provider: ProviderId, base: string): string {
  if (provider === "anthropic") return ANTHROPIC;
  let url: URL;
  try {
    url = new URL(base.trim());
  } catch {
    throw new AiProblem("This is not a web address.");
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && HERE.test(url.hostname))) {
    throw new AiProblem("The address must begin with https://, unless it is on this computer.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new AiProblem("The address may not contain a name, a password, ? or #.");
  }
  return url.href.replace(/\/+$/, "");
}

export function cleanKey(key: string): string {
  const clean = key.trim();
  if (clean.length > 1000 || /[^\x21-\x7e]/.test(clean)) throw new AiProblem("This is not a key.");
  return clean;
}

let transport: Promise<Transport> | undefined;
export function getTransport(): Promise<Transport> {
  transport ??= isTauri()
    ? import("./transport-desktop.ts").then((m) => m.desktopTransport())
    : import("./transport-web.ts").then((m) => m.webTransport());
  return transport;
}
