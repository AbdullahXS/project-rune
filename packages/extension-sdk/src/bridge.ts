import { createClient, type Transport } from "./client.ts";
import { scopeFor } from "./permissions.ts";
import {
  type CallName,
  type Calls,
  CHANNEL,
  type Hello,
  PROTOCOL_VERSION,
  type Reply,
  RuneError,
  type Settings,
  type Welcome,
} from "./protocol.ts";

/** The parts of `window` the bridge needs, so tests can supply their own. */
export interface FrameWindow {
  parent: { postMessage(message: unknown, targetOrigin: string): void };
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
}

export interface Extension {
  permissions: string[];
  config: Settings;
  api: ReturnType<typeof createClient>;
  can(scope: string): boolean;
  toast(message: string): Promise<null>;
  resize(height: number): Promise<null>;
  download(name: string, mime: string, text: string): Promise<null>;
}

/** Call once from inside the frame. Resolves when the host has answered. */
export function connect(
  frame: FrameWindow = window as unknown as FrameWindow,
  timeoutMs = 10_000,
): Promise<Extension> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      frame.removeEventListener("message", onWelcome);
      reject(new RuneError({ code: "no_host", message: "No host answered" }));
    }, timeoutMs);

    function onWelcome(event: MessageEvent) {
      const data = event.data as Welcome | undefined;
      const port = event.ports[0];
      if (event.source !== (frame.parent as unknown) || !port) return;
      if (data?.channel !== CHANNEL || data.type !== "welcome") return;
      clearTimeout(timer);
      frame.removeEventListener("message", onWelcome);
      if (data.version !== PROTOCOL_VERSION) {
        reject(new RuneError({ code: "version", message: "The host speaks another version" }));
        return;
      }
      resolve(extensionOver(port, data));
    }

    frame.addEventListener("message", onWelcome);
    const hello: Hello = { channel: CHANNEL, type: "hello", versions: [PROTOCOL_VERSION] };
    // A sandboxed frame has no origin of its own and cannot know the host's: the reply is
    // checked by its source, and nothing secret is in this message.
    frame.parent.postMessage(hello, "*");
  });
}

function extensionOver(port: MessagePort, welcome: Welcome): Extension {
  const waiting = new Map<number, (reply: Reply) => void>();
  let next = 1;
  port.onmessage = (event: MessageEvent<Reply>) => {
    waiting.get(event.data.id)?.(event.data);
    waiting.delete(event.data.id);
  };

  function call<N extends CallName>(method: N, params: Calls[N]["params"]) {
    return new Promise<Calls[N]["result"]>((resolve, reject) => {
      const id = next++;
      waiting.set(id, (reply) => {
        if (reply.ok) resolve(reply.result as Calls[N]["result"]);
        else reject(new RuneError(reply.error));
      });
      port.postMessage({ id, method, params });
    });
  }

  const can = (scope: string) => welcome.permissions.includes(scope);
  const send: Transport = async (request) => {
    const scope = scopeFor(request.method, request.path);
    if (scope === undefined || (scope !== null && !can(scope))) {
      throw new RuneError({
        code: "missing_scope",
        message: `Not permitted: ${request.method} ${request.path}`,
      });
    }
    return call("api.request", request);
  };

  return {
    permissions: welcome.permissions,
    config: welcome.config,
    api: createClient(send),
    can,
    toast: (message) => call("ui.toast", { message }),
    resize: (height) => call("ui.resize", { height }),
    download: (name, mime, text) => call("file.download", { name, mime, text }),
  };
}
