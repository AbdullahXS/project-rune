import { readFileSync } from "node:fs";
import type { Connect, Plugin } from "vite";

export const FRAME_PATH = "/extension-frame.html";

/** The production header, read from the Caddyfile so the two cannot differ. */
export function framePolicy(): string {
  const caddyfile = readFileSync(
    new URL("../../infrastructure/Caddyfile", import.meta.url),
    "utf8",
  );
  const found =
    /handle \/extension-frame\.html \{[\s\S]*?header Content-Security-Policy "([^"]+)"/.exec(
      caddyfile,
    );
  if (!found?.[1]) throw new Error("No extension frame policy in infrastructure/Caddyfile");
  return found[1];
}

/** Sends that header from the dev and preview servers too. */
export function extensionFrame(): Plugin {
  const add = (middlewares: Connect.Server) => {
    const policy = framePolicy();
    middlewares.use((request, response, next) => {
      if (request.url?.split("?")[0] === FRAME_PATH) {
        response.setHeader("Content-Security-Policy", policy);
      }
      next();
    });
  };
  return {
    name: "rune-extension-frame",
    configureServer: (server) => add(server.middlewares),
    configurePreviewServer: (server) => add(server.middlewares),
  };
}
