/**
 * The messages between a sandboxed extension and the studio that hosts it (version 1).
 *
 * 1. The frame posts `hello` to its parent.
 * 2. The host checks the message came from that frame, then posts `welcome` back and transfers
 *    one end of a MessageChannel. Everything after this travels over the port.
 * 3. The extension sends `Call`s; the host answers each with a `Reply` carrying the same id.
 */
export const PROTOCOL_VERSION = 1;
export const CHANNEL = "rune-extension";

export interface Hello {
  channel: typeof CHANNEL;
  type: "hello";
  versions: number[];
}

export type Settings = Record<string, string | number | boolean>;

export interface Welcome {
  channel: typeof CHANNEL;
  type: "welcome";
  version: number;
  permissions: string[];
  /** Non-secret settings only. Secrets never reach the frame. */
  config: Settings;
}

export type Method = "GET" | "POST" | "PUT" | "PATCH";

export interface ApiRequest {
  method: Method;
  /** Starts with /v1/. */
  path: string;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  idempotencyKey?: string;
}

export interface Calls {
  "api.request": { params: ApiRequest; result: unknown };
  "ui.toast": { params: { message: string }; result: null };
  "ui.resize": { params: { height: number }; result: null };
  "file.download": { params: { name: string; mime: string; text: string }; result: null };
}

export type CallName = keyof Calls;

export interface Call<N extends CallName = CallName> {
  id: number;
  method: N;
  params: Calls[N]["params"];
}

export interface Failure {
  code: string;
  message: string;
  status?: number;
}

export type Reply =
  { id: number; ok: true; result: unknown } | { id: number; ok: false; error: Failure };

export class RuneError extends Error {
  readonly code: string;
  readonly status: number | undefined;

  constructor(failure: Failure) {
    super(failure.message);
    this.name = "RuneError";
    this.code = failure.code;
    this.status = failure.status;
  }
}
