// The studio side of extension-sandbox.spec.ts: built for production and run under the app's
// own policy.
import { createHost } from "../../../packages/extension-sdk/src/host.ts";
import type { Settings } from "../../../packages/extension-sdk/src/protocol.ts";

export interface Run {
  html: string;
  sha256: string;
  permissions: string[];
  config: Settings;
}

const seen = { toasts: [] as string[], downloads: [] as string[][], errors: [] as string[] };

function start(run: Run) {
  const iframe = document.createElement("iframe");
  iframe.title = "extension";
  iframe.style.cssText = "width:900px;height:500px";
  document.body.append(iframe);
  createHost({
    iframe,
    package: run,
    apiBase: "/api",
    getGrant: async () => ({
      token: "host-only-token",
      expires_at: new Date(Date.now() + 300_000).toISOString(),
      permissions: run.permissions,
      config: run.config,
    }),
    onToast: (message) => seen.toasts.push(message),
    onDownload: (...file) => seen.downloads.push(file),
    onError: (error) => seen.errors.push(error.code),
    startTimeoutMs: 5000,
  });
}

Object.assign(window, { start, seen });
