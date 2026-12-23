/**
 * The studio's side of the bridge. The host is the trust boundary: it keeps the token, checks
 * every call against the granted permissions, and only ever talks to /v1 on the API.
 */
import { readReply, urlFor } from "./client.ts";
import { scopeFor } from "./permissions.ts";
import {
  type ApiRequest,
  type Call,
  CHANNEL,
  type Failure,
  type Hello,
  PROTOCOL_VERSION,
  RuneError,
  type Settings,
  type Welcome,
} from "./protocol.ts";

/** What `POST /orgs/{org}/extensions/{id}/token` returns. */
export interface Grant {
  token: string;
  expires_at: string;
  permissions: string[];
  config: Settings;
}

export interface HostOptions {
  /** The window that receives the frame's `hello`. */
  window: {
    addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
    removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  };
  /** `iframe.contentWindow`. */
  frame: () => unknown;
  apiBase: string;
  getGrant: () => Promise<Grant>;
  onToast: (message: string) => void;
  onResize?: (height: number) => void;
  /** Saves a file for the person. The sandbox cannot do that itself. */
  onDownload: (name: string, mime: string, text: string) => void;
  fetcher?: typeof fetch;
}

const METHODS = ["GET", "POST", "PUT", "PATCH"];
const DOWNLOAD_TYPES = ["text/csv", "text/plain", "application/json"];
const MAX_DOWNLOAD = 5_000_000;

const refuse = (code: string, message: string) => new RuneError({ code, message });

/** Returns a function that disconnects. */
export function createHost(options: HostOptions): () => void {
  const fetcher = options.fetcher ?? fetch;
  let grant: Grant | undefined;
  let port: MessagePort | undefined;

  async function current(fresh = false): Promise<Grant> {
    if (fresh || !grant || Date.parse(grant.expires_at) - Date.now() < 30_000) {
      grant = await options.getGrant();
    }
    return grant;
  }

  async function api(request: ApiRequest, retried = false): Promise<unknown> {
    const { method, path } = request;
    const scope = METHODS.includes(method) ? scopeFor(method, path) : undefined;
    const { token, permissions } = await current(retried);
    if (scope === undefined || (scope !== null && !permissions.includes(scope))) {
      throw refuse("missing_scope", "That call is not permitted");
    }
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (request.body !== undefined) headers["Content-Type"] = "application/json";
    if (request.idempotencyKey) {
      headers["Idempotency-Key"] = String(request.idempotencyKey).slice(0, 200);
    }
    const response = await fetcher(urlFor(options.apiBase, request), {
      method,
      headers,
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
      credentials: "omit", // never the person's session
      redirect: "error",
    });
    if (response.status === 401 && !retried) return api(request, true);
    return readReply(response);
  }

  async function handle(call: Call): Promise<unknown> {
    const params = (call.params ?? {}) as Record<string, unknown>;
    switch (call.method) {
      case "api.request":
        return api(params as unknown as ApiRequest);
      case "ui.toast":
        options.onToast(String(params.message).slice(0, 300));
        return null;
      case "ui.resize": {
        const height = Number(params.height);
        if (Number.isFinite(height)) options.onResize?.(Math.min(Math.max(height, 100), 4000));
        return null;
      }
      case "file.download": {
        const mime = String(params.mime);
        const text = String(params.text);
        if (!DOWNLOAD_TYPES.includes(mime) || text.length > MAX_DOWNLOAD) {
          throw refuse("bad_download", "That file cannot be saved");
        }
        const name = String(params.name).replace(/[^A-Za-z0-9._ -]/g, "_");
        options.onDownload(name.replace(/^\.+/, "").slice(0, 100) || "download", mime, text);
        return null;
      }
      default:
        throw refuse("unknown_method", "Unknown method");
    }
  }

  async function answer(to: MessagePort, call: Call) {
    try {
      to.postMessage({ id: call.id, ok: true, result: await handle(call) });
    } catch (error) {
      const failure: Failure =
        error instanceof RuneError
          ? { code: error.code, message: error.message, status: error.status }
          : { code: "host_error", message: "The request failed" };
      to.postMessage({ id: call.id, ok: false, error: failure });
    }
  }

  async function onHello(event: MessageEvent) {
    const data = event.data as Hello | undefined;
    const source = event.source;
    if (!source || source !== options.frame()) return;
    if (data?.channel !== CHANNEL || data.type !== "hello") return;
    // One connection per frame: a second hello means the frame navigated or reloaded.
    if (port || !data.versions?.includes(PROTOCOL_VERSION)) return;
    const channel = new MessageChannel();
    port = channel.port1;
    const { permissions, config } = await current();
    const to = channel.port1;
    to.onmessage = (message: MessageEvent<Call>) => void answer(to, message.data);
    const welcome: Welcome = {
      channel: CHANNEL,
      type: "welcome",
      version: PROTOCOL_VERSION,
      permissions,
      config,
    };
    // The frame's origin is opaque, so "*" is the only target that reaches it.
    (source as unknown as Window).postMessage(welcome, "*", [channel.port2]);
  }

  options.window.addEventListener("message", onHello);
  return () => {
    options.window.removeEventListener("message", onHello);
    port?.close();
  };
}
