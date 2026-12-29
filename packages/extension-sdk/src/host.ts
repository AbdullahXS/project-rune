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

/** What `GET /orgs/{org}/extensions/{id}/package` returns. */
export interface Package {
  html: string;
  sha256: string;
}

/** The parts of an `<iframe>` the host uses. */
export interface Frame {
  readonly contentWindow: unknown;
  src: string;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  addEventListener(type: "load", listener: () => void): void;
  removeEventListener(type: "load", listener: () => void): void;
}

export interface HostOptions {
  /** An empty iframe already in the page. The host sets its sandbox and address. */
  iframe: Frame;
  package: Package;
  /** Absolute, or a path on this origin such as `/api`. */
  apiBase: string;
  getGrant: () => Promise<Grant>;
  onToast: (message: string) => void;
  onResize?: (height: number) => void;
  /** Saves a file for the person. The sandbox cannot do that itself. */
  onDownload: (name: string, mime: string, text: string) => void;
  /** The extension was not started, or was stopped. The frame is already disconnected. */
  onError: (error: RuneError) => void;
  /** Where the frame page is. Chosen automatically for the web and the desktop app. */
  frameUrl?: string;
  /** How long the extension has to connect. */
  startTimeoutMs?: number;
  fetcher?: typeof fetch;
  /** The window that receives the frame's messages. */
  window?: {
    addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
    removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  };
}

/** The desktop app serves the frame page from its own scheme, with the same policy. */
export function defaultFrameUrl(
  desktop = "__TAURI_INTERNALS__" in globalThis,
  userAgent = globalThis.navigator?.userAgent ?? "",
): string {
  if (!desktop) return "/extension-frame.html";
  // Apple keeps the name of a scheme; the others make a web address of it.
  const origin = /Windows|Android/.test(userAgent)
    ? "http://rune-ext.localhost"
    : "rune-ext://localhost";
  return `${origin}/extension-frame.html`;
}

/** SHA-256 as hex. Needs a secure context: HTTPS, or localhost. */
async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const METHODS = ["GET", "POST", "PUT", "PATCH"];
const DOWNLOAD_TYPES = ["text/csv", "text/plain", "application/json"];
const MAX_DOWNLOAD = 5_000_000;

const refuse = (code: string, message: string) => new RuneError({ code, message });

/** Returns a function that disconnects. */
export function createHost(options: HostOptions): () => void {
  const fetcher = options.fetcher ?? fetch;
  const host: NonNullable<HostOptions["window"]> =
    options.window ?? (globalThis.window as NonNullable<HostOptions["window"]>);
  const { iframe } = options;
  let grant: Grant | undefined;
  let port: MessagePort | undefined;
  let sent = false;
  let greeted = false;
  let closed = false;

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

  const left = () => stop("navigated", "The extension tried to leave its page");

  async function onReady(source: Window) {
    if (sent) return left(); // the page was reloaded: it gets nothing again
    sent = true;
    const { html, sha256: expected } = options.package;
    const actual = await sha256(html).catch(() => "");
    if (actual !== expected) {
      stop("integrity", "The extension does not match its reviewed package");
      return;
    }
    // The frame's origin is opaque, so "*" is the only target that reaches it.
    if (!closed) source.postMessage({ channel: CHANNEL, type: "load", html }, "*");
  }

  async function onHello(source: Window, data: Hello) {
    // One connection per frame: a second hello means the page inside was replaced.
    if (!sent || greeted || !data.versions?.includes(PROTOCOL_VERSION)) return;
    greeted = true;
    const { permissions, config } = await current();
    if (closed) return;
    const channel = new MessageChannel();
    port = channel.port1;
    const to = channel.port1;
    to.onmessage = (message: MessageEvent<Call>) => void answer(to, message.data);
    const welcome: Welcome = {
      channel: CHANNEL,
      type: "welcome",
      version: PROTOCOL_VERSION,
      permissions,
      config,
    };
    source.postMessage(welcome, "*", [channel.port2]);
  }

  function onMessage(event: MessageEvent) {
    const data = event.data as { channel?: string; type?: string } | undefined;
    const source = event.source as unknown as Window | null;
    if (!source || source !== iframe.contentWindow || data?.channel !== CHANNEL) return;
    if (data.type === "ready") void onReady(source);
    if (data.type === "hello") {
      onHello(source, data as Hello).catch(() => stop("host_error", "The extension did not start"));
    }
  }

  function disconnect() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    host.removeEventListener("message", onMessage);
    iframe.removeEventListener("load", onLoad);
    port?.close();
    iframe.removeAttribute("src");
    iframe.src = "about:blank";
  }

  function stop(code: string, message: string) {
    if (closed) return;
    disconnect();
    options.onError(new RuneError({ code, message }));
  }

  // Two loads are expected: the frame page, then the package written into it (their order
  // against `hello` varies). Any further one means the extension navigated.
  let loads = 0;
  const onLoad = () => {
    if (++loads > 2) left();
  };
  const timer = setTimeout(() => {
    if (!greeted) stop("load_failed", "The extension did not start");
  }, options.startTimeoutMs ?? 15_000);

  host.addEventListener("message", onMessage);
  iframe.addEventListener("load", onLoad);
  iframe.setAttribute("sandbox", "allow-scripts"); // nothing else, whatever the page set
  iframe.setAttribute("referrerpolicy", "no-referrer");
  iframe.removeAttribute("srcdoc");
  iframe.src = options.frameUrl ?? defaultFrameUrl();
  return disconnect;
}
