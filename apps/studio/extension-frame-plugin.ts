import { readFileSync } from "node:fs";
import type { Connect, Plugin } from "vite";

export const FRAME_PATH = "/extension-frame.html";

const readCaddyfile = () =>
  readFileSync(new URL("../../infrastructure/Caddyfile", import.meta.url), "utf8");

/** The production header, read from the Caddyfile so the two cannot differ. */
export function framePolicy(): string {
  const caddyfile = readCaddyfile();
  const found =
    /handle \/extension-frame\.html \{[\s\S]*?header Content-Security-Policy "([^"]+)"/.exec(
      caddyfile,
    );
  if (!found?.[1]) throw new Error("No extension frame policy in infrastructure/Caddyfile");
  return found[1];
}

/** What pages may ask the person for: Studio's own, and all others (extensions among them). */
export function permissionsPolicy(page: "app" | "other"): string {
  const block = page === "app" ? /\n\thandle \{[\s\S]*?/ : /\n\t/;
  const found = new RegExp(`${block.source}header Permissions-Policy "([^"]+)"`).exec(
    readCaddyfile(),
  );
  if (!found?.[1]) throw new Error("No permissions policy in infrastructure/Caddyfile");
  return found[1];
}

/** The policy of the app itself, with Caddy's `{$NAME:default}` filled in. */
export function appPolicy(): string {
  const caddyfile = readCaddyfile();
  const found = /\n\thandle \{[\s\S]*?header Content-Security-Policy "([^"]+)"/.exec(caddyfile);
  if (!found?.[1]) throw new Error("No policy for the app in infrastructure/Caddyfile");
  return found[1].replace(/\{\$\w+:([^}]*)\}/g, "$1");
}

/**
 * Sends these headers from the dev and preview servers too. With
 * RUNE_PREVIEW_POLICY the preview server gives the app its own policy as well, as in production.
 */
export function extensionFrame(): Plugin {
  const add = (middlewares: Connect.Server, app?: string) => {
    const policy = framePolicy();
    const permissions = { app: permissionsPolicy("app"), other: permissionsPolicy("other") };
    middlewares.use((request, response, next) => {
      const frame = request.url?.split("?")[0] === FRAME_PATH;
      response.setHeader("Permissions-Policy", permissions[frame ? "other" : "app"]);
      if (frame || app) {
        response.setHeader("Content-Security-Policy", frame ? policy : (app as string));
      }
      next();
    });
  };
  return {
    name: "rune-extension-frame",
    configureServer: (server) => add(server.middlewares),
    configurePreviewServer: (server) => {
      add(server.middlewares, process.env.RUNE_PREVIEW_POLICY ? appPolicy() : undefined);
    },
  };
}
